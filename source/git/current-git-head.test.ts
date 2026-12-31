import assert from 'node:assert';
import { suite, test } from 'mocha';
import { createCurrentGitHeadReader } from './current-git-head.ts';

suite('current-git-head', function () {
    test('reads and trims the current git head', async function () {
        const reader = createCurrentGitHeadReader({
            repositoryFolder: '/repo',
            async runGitCommand(command, commandArguments) {
                assert.strictEqual(command, 'git');
                assert.deepStrictEqual(commandArguments, [ '-C', '/repo', 'rev-parse', '--verify', 'HEAD' ]);
                return { standardOutput: 'abcdef123456\n', standardError: '' };
            }
        });

        assert.strictEqual(await reader(), 'abcdef123456');
    });

    test('shares one Git command between overlapping reads', async function () {
        const output = Promise.withResolvers<string>();
        let commands = 0;
        const read = createCurrentGitHeadReader({
            repositoryFolder: '/repo',
            async runGitCommand() {
                commands += 1;
                return { standardOutput: await output.promise, standardError: '' };
            }
        });
        const reads = [ read(), read(), read() ];
        output.resolve('abcdef123456');

        await Promise.all(reads);

        assert.strictEqual(commands, 1);
    });

    test('reads Git again after the pending command settles', async function () {
        const commits = [ 'first-head', 'next-head' ].values();
        const read = createCurrentGitHeadReader({
            repositoryFolder: '/repo',
            async runGitCommand() {
                const { value = '' } = commits.next();
                return { standardOutput: value, standardError: '' };
            }
        });
        const first = await read();
        const second = await read();

        assert.deepStrictEqual([ first, second ], [ 'first-head', 'next-head' ]);
    });

    test('returns undefined when git returns empty output', async function () {
        const reader = createCurrentGitHeadReader({
            repositoryFolder: '/repo',
            async runGitCommand() {
                return { standardOutput: '\n', standardError: '' };
            }
        });

        assert.strictEqual(await reader(), undefined);
    });

    test('returns undefined when git fails', async function () {
        const reader = createCurrentGitHeadReader({
            repositoryFolder: '/repo',
            async runGitCommand() {
                throw new Error('not a git repository');
            }
        });

        assert.strictEqual(await reader(), undefined);
    });
});
