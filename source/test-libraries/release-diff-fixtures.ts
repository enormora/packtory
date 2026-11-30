import { createFactory, createUnionFactory } from '@enormora/objectory';
import {
    modifiedFileContentChangeKind,
    type ModifiedFile,
    type PackageReleaseDiff
} from '../report/release-diff/file-set-diff.ts';
import { formatReleaseVersions, unpublishedVersionLabel } from '../report/release-diff/release-version-transition.ts';
import {
    previewDiffLineType,
    type PreviewDiffHunk,
    type PreviewDiffLine
} from '../report/preview/preview-document-diff.ts';

type TextContentChange = Extract<
    ModifiedFile['contentChange'],
    { readonly kind: typeof modifiedFileContentChangeKind.text; }
>;

type BinaryContentChange = Extract<
    ModifiedFile['contentChange'],
    { readonly kind: typeof modifiedFileContentChangeKind.binary; }
>;

type ModeOnlyContentChange = Extract<
    ModifiedFile['contentChange'],
    { readonly kind: typeof modifiedFileContentChangeKind.modeOnly; }
>;

const previewDiffLineFactory = createFactory<PreviewDiffLine>(function () {
    return {
        type: previewDiffLineType.remove,
        text: '-"version": "1.0.0"'
    };
});

const previewDiffHunkFactory = createFactory<PreviewDiffHunk>(function () {
    return {
        header: '@@ -1,1 +1,1 @@',
        lines: previewDiffLineFactory.asArray({ length: 1 })
    };
});

const textContentChangeFactory = createFactory<TextContentChange>(function () {
    return {
        kind: modifiedFileContentChangeKind.text,
        hunks: previewDiffHunkFactory.asArray({ length: 1 })
    };
});

const binaryContentChangeFactory = createFactory<BinaryContentChange>(function () {
    return { kind: modifiedFileContentChangeKind.binary };
});

const modeOnlyContentChangeFactory = createFactory<ModeOnlyContentChange>(function () {
    return { kind: modifiedFileContentChangeKind.modeOnly };
});

const contentChangeFactory = createUnionFactory([
    textContentChangeFactory,
    binaryContentChangeFactory,
    modeOnlyContentChangeFactory
]);

type ReleaseDiffLabels = Pick<PackageReleaseDiff, 'previousVersionLabel' | 'versionTransition'>;
type FirstPublication = Extract<PackageReleaseDiff, { readonly state: 'first-publish'; }>;

function existingReleaseLabels(overrides: Partial<ReleaseDiffLabels>): ReleaseDiffLabels {
    return {
        versionTransition: overrides.versionTransition ?? '1.0.0 -> 1.0.1',
        previousVersionLabel: overrides.previousVersionLabel ?? '1.0.0'
    };
}

function firstPublicationFixture(name: string, overrides: Partial<FirstPublication>): FirstPublication {
    const labels = formatReleaseVersions(unpublishedVersionLabel, '1.0.0');
    return {
        name,
        state: 'first-publish',
        previousVersionLabel: labels.previousVersionLabel,
        versionTransition: overrides.versionTransition ?? labels.versionTransition,
        files: overrides.files ?? { added: [], removed: [], modified: [], unchanged: [] }
    };
}

export function createPackageReleaseDiff(overrides: Partial<PackageReleaseDiff> = {}): PackageReleaseDiff {
    const name = overrides.name ?? 'package-a';
    if (overrides.state === 'first-publish') {
        return firstPublicationFixture(name, overrides);
    }
    const labels = existingReleaseLabels(overrides);
    const noFiles = { added: [], removed: [], modified: [], unchanged: [] } as const;
    if (overrides.state === 'unchanged') {
        return { ...labels, name, state: overrides.state, files: noFiles };
    }
    return { ...labels, name, state: 'changed', files: overrides.files ?? noFiles };
}

export const textModifiedFileFactory = createFactory<ModifiedFile>(function () {
    return {
        path: 'package.json',
        oldSizeBytes: 32,
        newSizeBytes: 35,
        oldIsExecutable: false,
        newIsExecutable: false,
        contentChange: contentChangeFactory
    };
});
