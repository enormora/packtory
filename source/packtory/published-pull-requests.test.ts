import assert from 'node:assert';
import { suite, test } from 'mocha';
import {
    pullRequestChangedFileFactory,
    type PullRequestChangedFileShape
} from '../test-libraries/pull-request-log-fixtures.ts';
import { changesPublishedPackage } from './published-pull-requests.ts';

type PullRequestChanges = {
    readonly changedFiles: readonly PullRequestChangedFileShape[];
    readonly label: string;
    readonly manifestFields: ReadonlyMap<number, readonly string[]>;
};

const manifestFile = pullRequestChangedFileFactory.build({ path: 'package.json' });
const lockFile = pullRequestChangedFileFactory.build({ path: 'package-lock.json' });
const sourceFile = pullRequestChangedFileFactory.build({ path: 'source/index.ts' });
const renamedSourceFile = pullRequestChangedFileFactory.build({
    path: 'archive/index.ts',
    previousPath: 'source/index.ts'
});
const developmentChange = new Map([ [ 7, [ 'devDependencies' ] ] ]);
const engineChange = new Map([ [ 7, [ 'devDependencies', 'engines' ] ] ]);

function changesPackage(input: PullRequestChanges): boolean {
    return changesPublishedPackage(
        { identifier: 7, title: 'Change package', label: input.label },
        {
            changedFilesByPullRequest: new Map([ [ 7, input.changedFiles ] ]),
            manifestFieldsByPullRequest: input.manifestFields,
            publishedManifestFields: [ 'engines' ],
            targetSourceFiles: [ 'package.json', 'package-lock.json', 'source/index.ts' ]
        }
    );
}

suite('published-pull-requests', function () {
    for (const label of [ 'upgrade', 'build' ]) {
        test(`accepts ${label} pull requests that change a published manifest field`, function () {
            const changedFiles = [ manifestFile, lockFile ];

            assert.strictEqual(changesPackage({ changedFiles, label, manifestFields: engineChange }), true);
        });

        test(`rejects ${label} pull requests that only change unpublished manifest fields`, function () {
            const changedFiles = [ manifestFile, lockFile ];

            assert.strictEqual(changesPackage({ changedFiles, label, manifestFields: developmentChange }), false);
        });

        test(`accepts ${label} pull requests whose manifest fields are unknown`, function () {
            const changedFiles = [ manifestFile ];

            assert.strictEqual(changesPackage({ changedFiles, label, manifestFields: new Map() }), true);
        });

        for (const file of [ sourceFile, renamedSourceFile ]) {
            test(`accepts ${label} pull requests that also change package source at ${file.path}`, function () {
                const changedFiles = [ manifestFile, file ];

                assert.strictEqual(changesPackage({ changedFiles, label, manifestFields: developmentChange }), true);
            });
        }
    }

    test('rejects dependency updates that only change a lockfile', function () {
        const changedFiles = [ lockFile ];

        assert.strictEqual(changesPackage({ changedFiles, label: 'upgrade', manifestFields: new Map() }), false);
    });

    test('accepts other pull requests that only change a lockfile', function () {
        const changedFiles = [ lockFile ];

        assert.strictEqual(changesPackage({ changedFiles, label: 'bug', manifestFields: new Map() }), true);
    });
});
