import type { ArtifactsBuilder } from '../../artifacts/artifacts-builder.ts';
import { canonicalizeReleaseArtifactFiles } from '../../bundle-emitter/release-artifact-canonicalizer.ts';
import type { FileDescription } from '../../file-manager/file-description.ts';
import {
    buildFileSetDiff,
    packageReleaseDiffState,
    type AddedFile,
    type PackageReleaseDiff
} from '../../report/release-diff/file-set-diff.ts';
import {
    formatReleaseVersions,
    unpublishedVersionLabel
} from '../../report/release-diff/release-version-transition.ts';
import { type BuildAndPublishResult, releaseArtifactComparisonOf } from '../package-publication.ts';

function asAddedFile(file: FileDescription): AddedFile {
    return {
        path: file.filePath,
        sizeBytes: Buffer.byteLength(file.content),
        isExecutable: file.isExecutable
    };
}

export function comparePreparedRelease(
    artifactsBuilder: Pick<ArtifactsBuilder, 'collectContents'>,
    name: string,
    buildResult: BuildAndPublishResult
): PackageReleaseDiff {
    const comparison = releaseArtifactComparisonOf(buildResult);
    const chosenVersion = buildResult.bundle.version;
    if (comparison.state === packageReleaseDiffState.unchanged) {
        return {
            name,
            state: comparison.state,
            ...formatReleaseVersions(comparison.previous.version, chosenVersion),
            files: { added: [], removed: [], modified: [], unchanged: [] }
        };
    }
    const newSideFiles = artifactsBuilder.collectContents(buildResult.bundle, 'package', buildResult.extraFiles);
    if (comparison.state === packageReleaseDiffState.firstPublish) {
        return {
            name,
            state: comparison.state,
            ...formatReleaseVersions(unpublishedVersionLabel, chosenVersion),
            files: { added: newSideFiles.map(asAddedFile), removed: [], modified: [], unchanged: [] }
        };
    }
    const files = buildFileSetDiff(
        canonicalizeReleaseArtifactFiles(comparison.previous.files),
        canonicalizeReleaseArtifactFiles(newSideFiles)
    );
    return {
        name,
        state: comparison.state,
        ...formatReleaseVersions(comparison.previous.version, chosenVersion),
        files
    };
}
