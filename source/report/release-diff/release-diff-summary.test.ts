import assert from 'node:assert';
import { suite, test } from 'mocha';
import type { FileSetDiff, PackageReleaseDiffStateView } from './file-set-diff.ts';
import { summarizeReleaseDiff } from './release-diff-summary.ts';

const emptyFiles = { added: [], removed: [], modified: [], unchanged: [] } as const;

function stateView(state: PackageReleaseDiffStateView['state']): PackageReleaseDiffStateView {
    return { state, files: emptyFiles };
}

function addedFile(path: string): FileSetDiff['added'][number] {
    return { path, sizeBytes: 0, isExecutable: false };
}

suite('release-diff-summary', function () {
    test('counts zero failed packages when none are reported', function () {
        const summary = summarizeReleaseDiff([], 0);
        assert.partialDeepStrictEqual(summary, {
            totalPackages: 0,
            failedPackages: 0
        });
    });

    test('classifies package states into changed, first-publish, and unchanged buckets', function () {
        const summary = summarizeReleaseDiff(
            [
                stateView('changed'),
                stateView('first-publish'),
                stateView('unchanged'),
                stateView('changed'),
                stateView('unchanged'),
                stateView('unchanged')
            ],
            0
        );
        assert.partialDeepStrictEqual(summary, {
            changedPackages: 2,
            firstPublishPackages: 1,
            unchangedPackages: 3,
            totalPackages: 6
        });
    });

    test('includes the failed package count in total but not in any other state bucket', function () {
        const summary = summarizeReleaseDiff([ stateView('changed') ], 2);
        assert.partialDeepStrictEqual(summary, {
            totalPackages: 3,
            failedPackages: 2,
            changedPackages: 1
        });
    });

    test('aggregates file counts across all packages', function () {
        const summary = summarizeReleaseDiff(
            [
                {
                    state: 'changed',
                    files: {
                        added: [ addedFile('a'), addedFile('b') ],
                        removed: [ addedFile('c') ],
                        modified: [],
                        unchanged: []
                    }
                },
                {
                    state: 'changed',
                    files: {
                        added: [ addedFile('d') ],
                        removed: [],
                        modified: [
                            {
                                path: 'e',
                                oldSizeBytes: 0,
                                newSizeBytes: 1,
                                oldIsExecutable: false,
                                newIsExecutable: false,
                                contentChange: { kind: 'binary' }
                            }
                        ],
                        unchanged: []
                    }
                },
                { state: 'first-publish', files: { ...emptyFiles, added: [ addedFile('f') ] } },
                stateView('unchanged')
            ],
            0
        );
        assert.partialDeepStrictEqual(summary, {
            addedFiles: 4,
            removedFiles: 1,
            modifiedFiles: 1
        });
    });
});
