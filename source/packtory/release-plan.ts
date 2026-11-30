import { bundleRelativePath, packageManifestFilePath } from '../common/package-layout.ts';
import { compareValues } from '../common/sort-values.ts';
import type { AnalyzedBundle } from '../dead-code-eliminator/analyzed-bundle.ts';
import type { FileDescription } from '../file-manager/file-description.ts';
import { buildFileSetDiff } from '../report/release-diff/file-set-diff.ts';
import { canonicalizeReleaseArtifactFiles } from '../bundle-emitter/release-artifact-canonicalizer.ts';
import {
    releaseAnalysisClassification,
    type ReleasePlanArtifacts,
    type ReleasePlanPackage
} from './packtory-results.ts';
import {
    type BuildAndPublishResult,
    releaseArtifactComparisonOf,
    type ReleaseArtifactComparison
} from './package-publication.ts';
import {
    attributeSelectedChangelogSourceFiles,
    attributeChangelogSourceFiles,
    changedPackageManifestDependencyNames,
    collectManifestChangelogSourceFiles,
    packageManifestDependencyVersions,
    type ChangelogSourceAttributionDependencies
} from './changelog-source-attribution.ts';

export type CollectReleaseArtifactFiles = (
    bundle: BuildAndPublishResult['bundle'],
    prefix: string | undefined,
    extraFiles: BuildAndPublishResult['extraFiles']
) => readonly FileDescription[];

type ChangelogSourceInputOptions = {
    readonly additionalPackageManifestAttributes: Readonly<Record<string, unknown>>;
    readonly mainPackageManifest: Readonly<Record<string, unknown>>;
    readonly additionalChangelogSourceFiles: {
        readonly packageFiles: readonly string[];
        readonly sharedFiles: readonly string[];
    };
};
type ReleasePlanPackageInput = {
    readonly changelogSourceOptions: ChangelogSourceInputOptions;
    readonly currentGitHead: string | undefined;
    readonly releaseClassification: ReleasePlanPackage['releaseClassification'];
    readonly releaseArtifactFiles: readonly FileDescription[];
};
type AttributedChangelogSourceFilesInput = {
    readonly analyzedBundle: AnalyzedBundle;
    readonly changelogSourceFiles: readonly string[];
    readonly changedArtifactFiles: readonly string[];
    readonly dependencies: ReleasePlanMapperDependencies;
    readonly releaseClassification: ReleasePlanPackage['releaseClassification'];
};

export type ReleasePlanMapperDependencies = ChangelogSourceAttributionDependencies;

function sortedUnique(values: readonly string[]): readonly string[] {
    return Array.from(new Set(values)).toSorted(compareValues);
}

function collectReleasePlanChangelogSourceFiles(resolveOptions: ChangelogSourceInputOptions): readonly string[] {
    return [
        ...resolveOptions.additionalChangelogSourceFiles.sharedFiles,
        ...resolveOptions.additionalChangelogSourceFiles.packageFiles
    ];
}

function collectReleasePlanManifestChangelogSourceFiles(
    resolveOptions: ChangelogSourceInputOptions
): readonly string[] {
    return collectManifestChangelogSourceFiles(
        {
            ...resolveOptions.mainPackageManifest,
            additionalPackageManifestAttributes: resolveOptions.additionalPackageManifestAttributes
        },
        collectReleasePlanChangelogSourceFiles(resolveOptions)
    );
}

function packageRelativeFiles(files: readonly FileDescription[]): readonly string[] {
    return sortedUnique(
        files.map(function (file) {
            return bundleRelativePath(file.filePath);
        })
    );
}

function sourceFilesFrom(analyzedBundle: AnalyzedBundle): readonly string[] {
    return sortedUnique(
        analyzedBundle.contents.flatMap(function (entry) {
            return entry.isGeneratedManifest ? [] : entry.fileDescription.inputFilePath;
        })
    );
}

function diffArtifactFiles(
    previousFiles: readonly FileDescription[],
    newFiles: readonly FileDescription[]
): readonly string[] {
    const diff = buildFileSetDiff(
        canonicalizeReleaseArtifactFiles(previousFiles),
        canonicalizeReleaseArtifactFiles(newFiles)
    );
    return sortedUnique([
        ...diff.added.map(function (file) {
            return bundleRelativePath(file.path);
        }),
        ...diff.removed.map(function (file) {
            return bundleRelativePath(file.path);
        }),
        ...diff.modified.map(function (file) {
            return bundleRelativePath(file.path);
        })
    ]);
}

function releasePlanArtifactsFrom(
    comparison: ReleaseArtifactComparison,
    newFiles: readonly FileDescription[]
): ReleasePlanArtifacts {
    if (comparison.state === 'first-publish') {
        return {
            artifactState: comparison.state,
            changed: true,
            previousVersion: undefined,
            previousGitHead: undefined,
            latestRegistryMetadata: undefined,
            changedArtifactFiles: packageRelativeFiles(newFiles)
        };
    }
    const { version, gitHead, publishedAt } = comparison.previous;
    const previousRelease = {
        previousVersion: version,
        previousGitHead: gitHead,
        latestRegistryMetadata: { version, gitHead, publishedAt }
    };
    return comparison.state === 'unchanged'
        ? { ...previousRelease, artifactState: comparison.state, changed: false, changedArtifactFiles: [] }
        : {
            ...previousRelease,
            artifactState: comparison.state,
            changed: true,
            changedArtifactFiles: diffArtifactFiles(comparison.previous.files, newFiles)
        };
}

function previousManifestContent(files: readonly FileDescription[] | undefined): string | undefined {
    return files
        ?.find(function (file) {
            return bundleRelativePath(file.filePath) === packageManifestFilePath;
        })
        ?.content;
}

function shouldAttributeAllBundleSources(releaseClassification: ReleasePlanPackage['releaseClassification']): boolean {
    return releaseClassification === releaseAnalysisClassification.unchanged;
}

async function attributedChangelogSourceFiles(input: AttributedChangelogSourceFilesInput): Promise<readonly string[]> {
    if (shouldAttributeAllBundleSources(input.releaseClassification)) {
        return attributeChangelogSourceFiles(input.dependencies, input.analyzedBundle, input.changelogSourceFiles);
    }

    return attributeSelectedChangelogSourceFiles(
        input.dependencies,
        input.analyzedBundle,
        input.changelogSourceFiles,
        new Set(input.changedArtifactFiles)
    );
}

export async function createReleasePlanPackage(
    dependencies: ReleasePlanMapperDependencies,
    analyzedBundle: AnalyzedBundle,
    buildResult: BuildAndPublishResult,
    input: ReleasePlanPackageInput
): Promise<ReleasePlanPackage> {
    const comparison = releaseArtifactComparisonOf(buildResult);
    const artifacts = releasePlanArtifactsFrom(comparison, input.releaseArtifactFiles);
    const changelogSourceFiles = collectReleasePlanManifestChangelogSourceFiles(input.changelogSourceOptions);
    const previousManifest = previousManifestContent(comparison.previous?.files);
    const { packageManifest } = buildResult.bundle;
    const changelogDependencyNames = previousManifest === undefined
        ? []
        : changedPackageManifestDependencyNames(previousManifest, packageManifest);
    const changelogDependencyUpdates = packageManifestDependencyVersions(packageManifest, changelogDependencyNames);
    return {
        name: buildResult.bundle.name,
        nextVersion: buildResult.bundle.version,
        releaseClassification: input.releaseClassification,
        currentGitHead: input.currentGitHead,
        ...artifacts,
        artifactFiles: packageRelativeFiles(input.releaseArtifactFiles),
        sourceFiles: sourceFilesFrom(analyzedBundle),
        changelogDependencyNames,
        changelogDependencyUpdates,
        changelogSourceFiles: await attributedChangelogSourceFiles({
            analyzedBundle,
            changedArtifactFiles: artifacts.changedArtifactFiles,
            changelogSourceFiles,
            dependencies,
            releaseClassification: input.releaseClassification
        })
    };
}
