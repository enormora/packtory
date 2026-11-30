import assert from 'node:assert';
import { suite, test } from 'mocha';
import { fake } from 'sinon';
import type { GeneratedChangelog } from '../../packtory/packtory-changelog.ts';
import type { ChangelogConfiguration } from './changelog-destinations.ts';
import { collectGitHubReleaseNotes } from './github-release-notes.ts';

const target = {
    name: 'package-a',
    tagName: 'package-a@1.0.1',
    version: '1.0.1'
};
const secondTarget = {
    name: 'package-b',
    tagName: 'package-b@1.0.1',
    version: '1.0.1'
};

const configuration: ChangelogConfiguration = {
    changelog: { outputs: [ { kind: 'package-file', path: 'CHANGELOG.md' } ] },
    packages: [ { name: 'package-a', sourcesFolder: 'packages/package-a' } ]
};
const explicitPathConfiguration: ChangelogConfiguration = {
    changelog: {
        outputs: [
            {
                kind: 'package-file',
                paths: { 'package-a': 'changelogs/package-a.md', 'package-b': 'changelogs/package-b.md' }
            }
        ]
    },
    packages: [
        { name: 'package-a', sourcesFolder: 'packages/package-a' },
        { name: 'package-b', sourcesFolder: 'packages/package-b' }
    ]
};

function generatedChangelog(packageMarkdownByName: ReadonlyMap<string, string>): GeneratedChangelog {
    return {
        groupedMarkdown: '',
        packageMarkdownByName,
        packageNamesWithoutChangelogEntries: []
    };
}

suite('github-release-notes', function () {
    suite('collection', function () {
        test('uses generated package release notes', async function () {
            const readFile = fake.rejects(new Error('unexpected read'));

            const notes = await collectGitHubReleaseNotes(
                { fileManager: { readFile }, workingDirectory: '/repo' },
                configuration,
                [ target ],
                generatedChangelog(new Map([ [ 'package-a', '## package-a 1.0.1\n\n* Generated' ] ]))
            );

            assert.strictEqual(notes[0]?.body, '## package-a 1.0.1\n\n* Generated');
            assert.strictEqual(readFile.callCount, 0);
        });
    });

    suite('recovery', function () {
        for (const heading of [
            '## 1.0.1',
            '##   1.0.1',
            '##\t1.0.1(2026-06-13)',
            '## package-a\t1.0.1',
            '## package-a   1.0.1',
            '## package-a 1.0.1(2026-06-13)',
            '## 1.0.1\tRelease'
        ]) {
            test(`recovers the exact release heading ${JSON.stringify(heading)}`, async function () {
                const markdown = `${heading}\n\n* Recovered`;
                const readFile = fake.resolves(markdown);
                const notes = await collectGitHubReleaseNotes(
                    { fileManager: { readFile }, workingDirectory: '/repo' },
                    configuration,
                    [ target ],
                    generatedChangelog(new Map())
                );
                assert.strictEqual(notes[0]?.body, markdown);
            });
        }

        test('recovers missing package release notes from the configured package changelog', async function () {
            const readFile = fake.resolves(
                '# Changelog\n\n## package-a 1.0.1\n\n* Recovered\n\n## package-a 1.0.0\n\n* Old'
            );

            const notes = await collectGitHubReleaseNotes(
                { fileManager: { readFile }, workingDirectory: '/repo' },
                configuration,
                [ target ],
                generatedChangelog(new Map())
            );

            assert.strictEqual(notes[0]?.body, '## package-a 1.0.1\n\n* Recovered');
            assert.strictEqual(readFile.firstCall.args[0], '/repo/packages/package-a/CHANGELOG.md');
        });

        test('recovers release notes with a version-only heading', async function () {
            const readFile = fake.resolves('# Changelog\n\n## 1.0.1 (2026-06-13)\n\n* Recovered');

            const changelog = generatedChangelog(new Map([ [ 'package-a', ' '.repeat(3) ] ]));
            const notes = await collectGitHubReleaseNotes(
                { fileManager: { readFile }, workingDirectory: '/repo' },
                configuration,
                [ target ],
                changelog
            );

            assert.strictEqual(notes[0]?.body, '## 1.0.1 (2026-06-13)\n\n* Recovered');
        });

        test('recovers release notes from the matching explicit package changelog path', async function () {
            const readFile = fake.resolves('## package-a 1.0.1\n\n* Recovered');

            const notes = await collectGitHubReleaseNotes(
                { fileManager: { readFile }, workingDirectory: '/repo' },
                explicitPathConfiguration,
                [ target ],
                generatedChangelog(new Map())
            );

            assert.strictEqual(notes[0]?.body, '## package-a 1.0.1\n\n* Recovered');
            assert.strictEqual(readFile.firstCall.args[0], '/repo/changelogs/package-a.md');
        });

        test('selects the matching explicit path for later package outputs', async function () {
            const readFile = fake.resolves('## package-b 1.0.1\n\n* Recovered');

            const notes = await collectGitHubReleaseNotes(
                { fileManager: { readFile }, workingDirectory: '/repo' },
                explicitPathConfiguration,
                [ secondTarget ],
                generatedChangelog(new Map())
            );

            assert.strictEqual(notes[0]?.body, '## package-b 1.0.1\n\n* Recovered');
            assert.strictEqual(readFile.firstCall.args[0], '/repo/changelogs/package-b.md');
        });
    });

    suite('rejections', function () {
        for (const heading of [
            '## package-a 1.0.10',
            '## package-a 1.0.1-beta',
            '## package-a1.0.1',
            '## package-ab 1.0.1',
            '## package-b 1.0.1',
            '## package-a 1x0x1',
            '# package-a 1.0.1',
            'prefix ## package-a 1.0.1',
            'package-a ## 1.0.1',
            '1.0.1 ## Release',
            '## package-a',
            '## 1.0.1suffix',
            '##1.0.1',
            '1.0.1',
            'package-a 1.0.1'
        ]) {
            test(`rejects the unrelated release heading ${JSON.stringify(heading)}`, async function () {
                const readFile = fake.resolves(`${heading}\n\n* Unrelated`);
                const notes = collectGitHubReleaseNotes(
                    { fileManager: { readFile }, workingDirectory: '/repo' },
                    configuration,
                    [ target ],
                    generatedChangelog(new Map())
                );
                await assert.rejects(notes, /GitHub release notes for "package-a@1.0.1" could not be generated/u);
            });
        }

        test('rejects when no package changelog output path is configured', async function () {
            const readFile = fake.resolves('unexpected');

            const releaseNotes = collectGitHubReleaseNotes(
                { fileManager: { readFile }, workingDirectory: '/repo' },
                    {
                        changelog: { outputs: [ { kind: 'github-release' } ] },
                        packages: [ { name: 'package-a', sourcesFolder: 'packages/package-a' } ]
                    },
                [ target ],
                generatedChangelog(new Map())
            );
            await assert.rejects(
                releaseNotes,
                /GitHub release notes for "package-a@1.0.1" could not be generated/u
            );
            assert.strictEqual(readFile.callCount, 0);
        });

        test('rejects configured changelogs without a matching release heading', async function () {
            const readFile = fake.resolves('# Changelog\n\n## package-a 1.0.0\n\n* Old');

            const releaseNotes = collectGitHubReleaseNotes(
                { fileManager: { readFile }, workingDirectory: '/repo' },
                configuration,
                [ target ],
                generatedChangelog(new Map())
            );
            await assert.rejects(
                releaseNotes,
                /GitHub release notes for "package-a@1.0.1" could not be generated/u
            );
        });

        test('rejects configured changelogs without release headings', async function () {
            const readFile = fake.resolves('# Changelog\n\nNo release headings yet.');

            const releaseNotes = collectGitHubReleaseNotes(
                { fileManager: { readFile }, workingDirectory: '/repo' },
                configuration,
                [ target ],
                generatedChangelog(new Map())
            );
            await assert.rejects(
                releaseNotes,
                /GitHub release notes for "package-a@1.0.1" could not be generated/u
            );
        });

        test('rejects configured changelogs whose matching release heading has only whitespace', async function () {
            const readFile = fake.resolves('# Changelog\n\n## package-a 1.0.1\n  \n## package-a 1.0.0\n\n* Old');

            const releaseNotes = collectGitHubReleaseNotes(
                { fileManager: { readFile }, workingDirectory: '/repo' },
                configuration,
                [ target ],
                generatedChangelog(new Map())
            );
            await assert.rejects(
                releaseNotes,
                /GitHub release notes for "package-a@1.0.1" could not be generated/u
            );
        });

        test('rejects when the configured changelog file is missing', async function () {
            const missingFile = Object.assign(new Error('missing file'), { code: 'ENOENT' });
            const readFile = fake.rejects(missingFile);

            const releaseNotes = collectGitHubReleaseNotes(
                { fileManager: { readFile }, workingDirectory: '/repo' },
                configuration,
                [ target ],
                generatedChangelog(new Map())
            );
            await assert.rejects(
                releaseNotes,
                /GitHub release notes for "package-a@1.0.1" could not be generated/u
            );
        });

        test('rethrows configured changelog read failures', async function () {
            const readFailure = new Error('permission denied');
            const readFile = fake.rejects(readFailure);

            const releaseNotes = collectGitHubReleaseNotes(
                { fileManager: { readFile }, workingDirectory: '/repo' },
                configuration,
                [ target ],
                generatedChangelog(new Map())
            );
            await assert.rejects(
                releaseNotes,
                /permission denied/u
            );
        });

        test('rejects targets without generated or configured release notes', async function () {
            const readFile = fake.resolves('# Changelog\n\n## package-a 1.0.1');

            const releaseNotes = collectGitHubReleaseNotes(
                { fileManager: { readFile }, workingDirectory: '/repo' },
                configuration,
                [ target ],
                generatedChangelog(new Map())
            );
            await assert.rejects(
                releaseNotes,
                /GitHub release notes for "package-a@1.0.1" could not be generated/u
            );
        });
    });
});
