import assert from 'node:assert';
import { setImmediate as waitForNextIteration } from 'node:timers/promises';
import { suite, test } from 'mocha';
import {
    createPullRequestManifestFieldsReader,
    type PullRequestManifestFieldsReader
} from './pull-request-manifest-history.ts';

const logArguments = [
    '-C',
    '/repo',
    'log',
    '--first-parent',
    '--no-patch',
    '--diff-filter=M',
    '--format=%H %s',
    'base..HEAD',
    '--',
    'package.json'
];

function readerFor(
    log: string,
    manifestByRevision: Readonly<Record<string, Readonly<Record<string, unknown>>>>
): PullRequestManifestFieldsReader {
    const outputByCommand = new Map([
        [ logArguments.join(' '), log ],
        ...Object.entries(manifestByRevision).map(function ([ revision, manifest ]) {
            return [ `-C /repo show ${revision}:package.json`, JSON.stringify(manifest) ] as const;
        })
    ]);
    return createPullRequestManifestFieldsReader({
        repositoryFolder: '/repo',
        async runGitCommand(command, commandArguments) {
            assert.strictEqual(command, 'git');
            const standardOutput = outputByCommand.get(commandArguments.join(' '));
            assert.notStrictEqual(standardOutput, undefined, `Unexpected command: ${commandArguments.join(' ')}`);
            return { standardOutput: String(standardOutput), standardError: '' };
        }
    });
}

suite('pull-request-manifest-history', function () {
    test('reads the manifest fields changed by a merge commit', async function () {
        const read = readerFor('aaa Merge pull request #71 from owner/engines\n', {
            'aaa^1': { engines: { node: '>=22' } },
            aaa: { engines: { node: '>=24' } }
        });

        assert.deepStrictEqual(await read('base'), new Map([ [ 71, [ 'engines' ] ] ]));
    });

    test('reads the manifest fields changed by a squashed pull request', async function () {
        const read = readerFor('aaa Fix #3 in the parser (#82)\n', {
            'aaa^1': { dependencies: { react: '18.0.0' } },
            aaa: { dependencies: { react: '19.0.0' } }
        });

        assert.deepStrictEqual(await read('base'), new Map([ [ 82, [ 'dependencies.react' ] ] ]));
    });

    test('attributes a reverted merge to the original pull request', async function () {
        const read = readerFor('aaa Revert "Merge pull request #71 from owner/engines"\n', {
            'aaa^1': { engines: { node: '>=24' } },
            aaa: { engines: { node: '>=22' } }
        });

        assert.deepStrictEqual(await read('base'), new Map([ [ 71, [ 'engines' ] ] ]));
    });

    test('combines the fields of all commits that belong to one pull request', async function () {
        const read = readerFor(
            [ 'bbb Add license (#71)', 'aaa Merge pull request #71 from owner/engines', '' ].join('\n'),
            {
                'aaa^1': {},
                aaa: { engines: { node: '>=24' } },
                'bbb^1': { engines: { node: '>=24' } },
                bbb: { engines: { node: '>=24' }, license: 'MIT' }
            }
        );

        assert.deepStrictEqual(await read('base'), new Map([ [ 71, [ 'license', 'engines' ] ] ]));
    });

    for (
        const subject of [
            'Edit the manifest directly for #71',
            'Continue (#71) in the manifest',
            'Explain Merge pull request #71 from owner/engines'
        ]
    ) {
        test(`skips the commit "${subject}" because it belongs to no pull request`, async function () {
            const read = readerFor(`aaa ${subject}\n`, {});

            assert.deepStrictEqual(await read('base'), new Map());
        });
    }

    test('limits how many commits it reads at once', async function () {
        const commitCount = 12;
        let activeReads = 0;
        let highestActiveReads = 0;
        const read = createPullRequestManifestFieldsReader({
            repositoryFolder: '/repo',
            async runGitCommand(_command, commandArguments) {
                if (commandArguments.includes('log')) {
                    const commits = Array.from({ length: commitCount }, function (_value, index) {
                        return `commit${index} Change manifest (#${index})`;
                    });
                    return { standardOutput: commits.join('\n'), standardError: '' };
                }
                activeReads += 1;
                highestActiveReads = Math.max(highestActiveReads, activeReads);
                await waitForNextIteration();
                activeReads -= 1;
                return { standardOutput: '{}', standardError: '' };
            }
        });

        const fields = await read('base');

        assert.deepStrictEqual([ fields.size, highestActiveReads ], [ commitCount, 8 ]);
    });

    test('returns no fields when no commit modified the manifest', async function () {
        const read = readerFor('', {});

        assert.deepStrictEqual(await read('base'), new Map());
    });
});
