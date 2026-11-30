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
    formatFirstReleaseVersion,
    formatReleaseVersions
} from '../../report/release-diff/release-version-transition.ts';
import { releaseArtifactComparisonOf } from '../package-publication.ts';
import type { PreparedReleasePackage } from './publish-stage.ts';

function asAddedFile(file: FileDescription): AddedFile {
    return {
        path: file.filePath,
        sizeBytes: Buffer.byteLength(file.content),
        isExecutable: file.isExecutable
    };
}

export function comparePreparedRelease(
    artifactsBuilder: Pick<ArtifactsBuilder, 'collectContents'>,
    prepared: PreparedReleasePackage
): PackageReleaseDiff {
    const { resolvedPackage, result: buildResult } = prepared;
    const { name } = resolvedPackage.packagePlan.packageConfiguration;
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
            ...formatFirstReleaseVersion(chosenVersion),
            files: { added: newSideFiles.map(asAddedFile), removed: [], modified: [], unchanged: [] }
        };
    }
    return {
        name,
        state: comparison.state,
        ...formatReleaseVersions(comparison.previous.version, chosenVersion),
        files: buildFileSetDiff(
            canonicalizeReleaseArtifactFiles(comparison.previous.files),
            canonicalizeReleaseArtifactFiles(newSideFiles)
        )
    };
}
