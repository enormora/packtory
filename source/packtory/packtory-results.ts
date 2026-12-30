import type { Result } from 'true-myth';
import type { InspectedSymbol } from '../dead-code-eliminator/analyzed-bundle.ts';
import type { PackFormat } from '../pack-emitter/pack-emitter.ts';
import type {
    ArtifactEntry,
    ProgressBroadcaster as ProgressBroadcasterBase
} from '../progress/progress-broadcaster.ts';
import type { BuildReport as ReportBuildReport } from '../report/aggregator/report-types.ts';
import type { PackageReleaseDiff } from '../report/release-diff/file-set-diff.ts';
import {
    configurationErrorType,
    partialFailureType,
    type ConfigurationError,
    type PartialError
} from './operation-failures.ts';
import type { PackageInspectedFile } from './package-file-discovery.ts';
import {
    publicBuildAndPublishResult,
    type BuildAndPublishResult,
    type PublicBuildAndPublishResult
} from './package-publication.ts';
import {
    publicResolvedPackages,
    type CheckError,
    type PublicResolvedPackage,
    type ResolvedPackage
} from './resolved-package.ts';

export type UnsatisfiedPeerDependency = {
    readonly packageName: string;
    readonly peer: string;
};

export const packPackageFailureType = {
    bundleDependenciesUnsupported: 'bundle-dependencies-unsupported',
    outputFolderExists: 'output-folder-exists',
    outputRootNotDirectory: 'output-root-not-directory',
    packageNotFound: 'package-not-found',
    peerDependenciesUnsatisfied: 'peer-dependencies-unsatisfied',
    unsafeOutputFolder: 'unsafe-output-folder',
    vendorDependencyNotFound: 'vendor-dependency-not-found',
    vendorInvalidDependencyName: 'vendor-invalid-dependency-name',
    vendorSymlinkTargetOutsidePackage: 'vendor-symlink-target-outside-package'
} as const;

type PeerDependenciesUnsatisfiedFailure = {
    readonly type: typeof packPackageFailureType.peerDependenciesUnsatisfied;
    readonly packageName: string;
    readonly items: readonly [UnsatisfiedPeerDependency, ...(readonly UnsatisfiedPeerDependency[])];
};

type VendorSymlinkOutsidePackageFailure = {
    readonly type: typeof packPackageFailureType.vendorSymlinkTargetOutsidePackage;
    readonly packageName: string;
    readonly vendoredPackageName: string;
    readonly entryRelativePath: string;
    readonly resolvedTargetPath: string;
};

type VendorInvalidDependencyNameFailure = {
    readonly type: typeof packPackageFailureType.vendorInvalidDependencyName;
    readonly packageName: string;
    readonly sourcePackageName: string | undefined;
    readonly invalidDependencyName: string;
};

type VendorDependencyNotFoundFailure = {
    readonly type: typeof packPackageFailureType.vendorDependencyNotFound;
    readonly packageName: string;
    readonly sourcePackageName: string | undefined;
    readonly dependencyName: string;
};

type BundleDependenciesUnsupportedFailure = {
    readonly type: typeof packPackageFailureType.bundleDependenciesUnsupported;
    readonly packageName: string;
};

type OutputFolderExistsFailure = {
    readonly type: typeof packPackageFailureType.outputFolderExists;
    readonly packageName: string;
    readonly outputPath: string;
};

type OutputRootNotDirectoryFailure = {
    readonly type: typeof packPackageFailureType.outputRootNotDirectory;
    readonly outputPath: string;
};

type UnsafeOutputFolderFailure = {
    readonly type: typeof packPackageFailureType.unsafeOutputFolder;
    readonly packageName: string;
    readonly outputPath: string;
};

type PackageNotFoundFailure = {
    readonly type: typeof packPackageFailureType.packageNotFound;
    readonly packageName: string;
};

type PackPackageFailures = readonly [
    PeerDependenciesUnsatisfiedFailure,
    VendorDependencyNotFoundFailure,
    VendorInvalidDependencyNameFailure,
    VendorSymlinkOutsidePackageFailure,
    BundleDependenciesUnsupportedFailure,
    OutputFolderExistsFailure,
    OutputRootNotDirectoryFailure,
    UnsafeOutputFolderFailure,
    PackageNotFoundFailure
];

export type PackPackageFailure = PackPackageFailures[number];

export type BuildAndPublishAllOptions = {
    readonly dryRun: boolean;
    readonly stage: boolean;
    readonly collectReport?: boolean;
};

export type ResolveAndLinkAllOptions = {
    readonly collectReport?: boolean;
};

export type BuildReport = ReportBuildReport;

export const checksErrorType = 'checks';
export const previewResultType = {
    checks: checksErrorType,
    configuration: configurationErrorType,
    partial: partialFailureType,
    success: 'success'
} as const;
export const releaseAnalysisClassification = {
    dependencyOnly: 'dependency-only',
    firstPublish: 'first-publish',
    substantive: 'substantive',
    unchanged: 'unchanged'
} as const;

type ReportedOutcome<TResult, TReport extends BuildReport | undefined> = {
    readonly result: TResult;
    readonly getReport: () => TReport;
};

export type PublishAllOutcome = ReportedOutcome<PublishAllResult, BuildReport | undefined>;

export function createPublishAllOutcome(
    result: PublishAllResult,
    getReport: () => BuildReport | undefined
): PublishAllOutcome {
    return { result, getReport };
}

export type ResolveAndLinkAllOutcome = ReportedOutcome<ResolveAndLinkAllResult, BuildReport | undefined>;

export function createResolveAndLinkAllOutcome(
    result: ResolveAndLinkAllResult,
    getReport: () => BuildReport | undefined
): ResolveAndLinkAllOutcome {
    return { result, getReport };
}

type ReportedPartialFailure<TCompleted> = PartialError<TCompleted> & { readonly type: typeof partialFailureType; };

type ReportedOperationFailure<TCompleted> = CheckError | ConfigurationError | ReportedPartialFailure<TCompleted>;

export type PublishFailure = ReportedOperationFailure<PublicBuildAndPublishResult>;

export type PublishAllResult = Result<readonly PublicBuildAndPublishResult[], PublishFailure>;

export function publishPartialFailure(
    error: PartialError<BuildAndPublishResult>
): ReportedPartialFailure<PublicBuildAndPublishResult> {
    return { type: partialFailureType, ...error, succeeded: error.succeeded.map(publicBuildAndPublishResult) };
}

export type PartialErrorResult = {
    readonly type: typeof partialFailureType;
    readonly error: PartialError<PublicResolvedPackage>;
};

export function resolvePartialFailure(error: PartialError<ResolvedPackage>): PartialErrorResult {
    return {
        type: partialFailureType,
        error: { ...error, succeeded: publicResolvedPackages(error.succeeded) }
    };
}

export type InternalResolveAndLinkFailure = CheckError | PartialErrorResult;
export type ResolveAndLinkFailure = ConfigurationError | InternalResolveAndLinkFailure;
export type ResolveAndLinkAllResult = Result<readonly PublicResolvedPackage[], ResolveAndLinkFailure>;

type ReleasePackages<T> = readonly [T, ...T[]];

type ReleaseDiffFailure = ReportedOperationFailure<PackageReleaseDiff>;
export type ReleaseDiffAllResult = Result<ReleasePackages<PackageReleaseDiff>, ReleaseDiffFailure>;

export type ReleaseDiffAllOutcome = ReportedOutcome<ReleaseDiffAllResult, BuildReport>;

export function createReleaseDiffAllOutcome(
    result: ReleaseDiffAllResult,
    getReport: () => BuildReport
): ReleaseDiffAllOutcome {
    return { result, getReport };
}

export type PackageReleaseAnalysisClassification =
    typeof releaseAnalysisClassification[keyof typeof releaseAnalysisClassification];

export type ChangedReleaseClassification = 'dependency-only' | 'substantive';

export type PackageReleaseAnalysis =
    { readonly name: string; } &
    ({
        readonly classification: 'first-publish';
        readonly latestPublishedAt?: undefined;
        readonly latestPublishedVersion?: undefined;
    } | {
        readonly classification: ChangedReleaseClassification | 'unchanged';
        readonly latestPublishedAt: Date | undefined;
        readonly latestPublishedVersion: string;
    });

export type ReleaseAnalysis = {
    readonly classification: PackageReleaseAnalysisClassification;
    readonly mostRecentPublishedAt?: Date | undefined;
    readonly packageAnalyses: ReleasePackages<PackageReleaseAnalysis>;
};

type ReleaseAnalysisFailure = ReportedOperationFailure<PackageReleaseAnalysis>;
export type ReleaseAnalysisResult = Result<ReleaseAnalysis, ReleaseAnalysisFailure>;

export type ReleaseAnalysisOutcome = ReportedOutcome<ReleaseAnalysisResult, BuildReport>;

export function createReleaseAnalysisOutcome(
    result: ReleaseAnalysisResult,
    getReport: () => BuildReport
): ReleaseAnalysisOutcome {
    return { result, getReport };
}

export type ReleasePlanRegistryMetadata = {
    readonly version: string;
    readonly publishedAt: Date | undefined;
    readonly gitHead: string | undefined;
};

type ReleasePlanDependencyUpdate = {
    readonly name: string;
    readonly version: string;
};

type PreviousReleasePlanArtifacts = {
    readonly previousVersion: string;
    readonly previousGitHead: string | undefined;
    readonly latestRegistryMetadata: ReleasePlanRegistryMetadata;
};

type ChangedReleasePlanArtifacts = {
    readonly artifactState: 'changed';
    readonly changed: true;
    readonly releaseClassification: ChangedReleaseClassification;
    readonly changedArtifactFiles: readonly string[];
};
type UnchangedReleasePlanArtifacts = {
    readonly artifactState: 'unchanged';
    readonly changed: false;
    readonly releaseClassification: 'unchanged';
    readonly changedArtifactFiles: readonly [];
};
type ComparedReleasePlanArtifacts = ChangedReleasePlanArtifacts | UnchangedReleasePlanArtifacts;
type ExistingReleasePlanArtifacts = ComparedReleasePlanArtifacts & PreviousReleasePlanArtifacts;
type FirstReleasePlanArtifacts = {
    readonly artifactState: 'first-publish';
    readonly changed: true;
    readonly releaseClassification: 'first-publish';
    readonly previousVersion: undefined;
    readonly previousGitHead: undefined;
    readonly latestRegistryMetadata: undefined;
    readonly changedArtifactFiles: readonly string[];
};
export type ReleasePlanArtifacts = ExistingReleasePlanArtifacts | FirstReleasePlanArtifacts;

export type ReleasePlanPackage = ReleasePlanArtifacts & {
    readonly name: string;
    readonly nextVersion: string;
    readonly currentGitHead: string | undefined;
    readonly artifactFiles: readonly string[];
    readonly sourceFiles: readonly string[];
    readonly changelogManifestFields: readonly string[];
    readonly changelogDependencyNames: readonly string[];
    readonly changelogDependencyUpdates: readonly ReleasePlanDependencyUpdate[];
    readonly changelogSourceFiles: readonly string[];
};

export type ReleasePlan = {
    readonly packages: ReleasePackages<ReleasePlanPackage>;
};

export type GeneratedChangelog = {
    readonly groupedMarkdown: string;
    readonly packageNamesWithoutChangelogEntries: readonly string[];
    readonly packageMarkdownByName: ReadonlyMap<string, string>;
};

export type ReleasePlanFailure = ReportedOperationFailure<ReleasePlanPackage>;
export type ReleasePlanResult = Result<ReleasePlan, ReleasePlanFailure>;

export type ReleasePlanOutcome = ReportedOutcome<ReleasePlanResult, BuildReport>;

export function createReleasePlanOutcome(result: ReleasePlanResult, getReport: () => BuildReport): ReleasePlanOutcome {
    return { result, getReport };
}

export type PackPublicOptions = {
    readonly packageName: string;
    readonly format: PackFormat;
    readonly outputPath: string;
    readonly version: string;
    readonly vendorDependencies: boolean;
};

export type PackAllPublicOptions = {
    readonly outputPath: string;
    readonly version: string;
    readonly vendorDependencies: boolean;
};

export type PackAllSuccess = {
    readonly packageNames: readonly [string, ...(readonly string[])];
};

export type PackFailure = CheckError | ConfigurationError | PackPackageFailure | PartialErrorResult;

export type PackResult = Result<undefined, PackFailure>;

export type PackAllResult = Result<PackAllSuccess, PackFailure>;

export type PackOutcome = {
    readonly result: PackResult;
};

export function createPackOutcome(result: PackResult): PackOutcome {
    return { result };
}

export type PackAllOutcome = {
    readonly result: PackAllResult;
};

export function createPackAllOutcome(result: PackAllResult): PackAllOutcome {
    return { result };
}

export type PackageTree = {
    readonly packageName: string;
    readonly entries: readonly ArtifactEntry[];
};

export type PackageTreeFailure = CheckError | ConfigurationError | PackPackageFailure | PartialErrorResult;

export type PackageTreeResult = Result<PackageTree, PackageTreeFailure>;

export type PackageTreeOutcome = {
    readonly result: PackageTreeResult;
};

export function createPackageTreeOutcome(result: PackageTreeResult): PackageTreeOutcome {
    return { result };
}

export type PackageDependencyOrigin = 'bundle' | 'bundle-peer' | 'external';
export type PackageDependencyGroup = 'dependencies' | 'peerDependencies';

type PackageDependencyReference = {
    readonly sourcePath: string;
    readonly sourceSpecifier: string;
    readonly emittedSpecifier: string;
};

type EmittedManifestState = {
    readonly type: 'emitted';
    readonly group: PackageDependencyGroup;
    readonly version: string;
};

type InvalidManifestState = {
    readonly type: 'invalid-version';
    readonly group: PackageDependencyGroup;
    readonly version: string;
    readonly message: string;
};

type MissingManifestState = {
    readonly type: 'missing-version';
};

type VersionedManifestState = EmittedManifestState | InvalidManifestState;

export type PackageDependencyManifestState = MissingManifestState | VersionedManifestState;

export type PackageDependency = {
    readonly name: string;
    readonly origin: PackageDependencyOrigin;
    readonly manifest: PackageDependencyManifestState;
    readonly references: readonly PackageDependencyReference[];
};

export type PackageDependencyInspection = {
    readonly packageName: string;
    readonly dependencies: readonly PackageDependency[];
};

export type PackageInspectionFailure = ConfigurationError | PackPackageFailure | PartialErrorResult;

export type PackageDependencyInspectionResult = Result<
    PackageDependencyInspection,
    PackageInspectionFailure
>;

export type PackageDependencyInspectionOutcome = {
    readonly result: PackageDependencyInspectionResult;
};

export function createPackageDependencyInspectionOutcome(
    result: PackageDependencyInspectionResult
): PackageDependencyInspectionOutcome {
    return { result };
}

export type PackageFileInspection = {
    readonly packageName: string;
    readonly files: readonly PackageInspectedFile[];
};

export type PackageFileInspectionResult = Result<
    PackageFileInspection,
    PackageInspectionFailure
>;

export type PackageFileInspectionOutcome = {
    readonly result: PackageFileInspectionResult;
};

export function createPackageFileInspectionOutcome(result: PackageFileInspectionResult): PackageFileInspectionOutcome {
    return { result };
}

export type PackageSymbolInspection = {
    readonly packageName: string;
    readonly symbols: readonly InspectedSymbol[];
};

export type PackageSymbolInspectionResult = Result<
    PackageSymbolInspection,
    PackageInspectionFailure
>;

export type PackageSymbolInspectionOutcome = {
    readonly result: PackageSymbolInspectionResult;
};

type SideEffectsFalseDecision = { readonly type: 'side-effects-false'; };
type SideEffectsListDecision = { readonly type: 'side-effects-list'; readonly paths: readonly string[]; };
type SideEffectsOmittedDecision = {
    readonly type: 'side-effects-omitted';
    readonly reason: 'every-runtime-file-has-side-effects';
};
type UserProvidedSideEffectsDecision = {
    readonly type: 'user-provided-side-effects';
    readonly providedValue: unknown;
    readonly generated: GeneratedPackageSideEffectsDecision;
};

type GeneratedPackageSideEffectsDecisions = readonly [
    SideEffectsFalseDecision,
    SideEffectsListDecision,
    SideEffectsOmittedDecision
];

type PackageSideEffectsDecisions = readonly [
    GeneratedPackageSideEffectsDecision,
    UserProvidedSideEffectsDecision
];

export type GeneratedPackageSideEffectsDecision = GeneratedPackageSideEffectsDecisions[number];

export type PackageSideEffectsDecision = PackageSideEffectsDecisions[number];

export type PackageSideEffectsFile = {
    readonly sourcePath: string;
    readonly packagePath: string;
    readonly statements: readonly {
        readonly line: number;
        readonly kind: string;
    }[];
};

export type PackageSideEffectsInspection = {
    readonly packageName: string;
    readonly packageManifestDecision: PackageSideEffectsDecision;
    readonly impureFiles: readonly PackageSideEffectsFile[];
};

export type PackageSideEffectsInspectionResult = Result<
    PackageSideEffectsInspection,
    PackageInspectionFailure
>;

export type PackageSideEffectsInspectionOutcome = {
    readonly result: PackageSideEffectsInspectionResult;
};

export function createPackageSideEffectsInspectionOutcome(
    result: PackageSideEffectsInspectionResult
): PackageSideEffectsInspectionOutcome {
    return { result };
}

export type Packtory = {
    analyzeReleaseAgainstLatestPublished: (configuration: unknown) => Promise<ReleaseAnalysisOutcome>;
    buildAndPublishAll: (configuration: unknown, options: BuildAndPublishAllOptions) => Promise<PublishAllOutcome>;
    diffAgainstLatestPublished: (configuration: unknown) => Promise<ReleaseDiffAllOutcome>;
    inspectPackageDependencies: (
        configuration: unknown,
        packageName: string
    ) => Promise<PackageDependencyInspectionOutcome>;
    inspectPackageFiles: (
        configuration: unknown,
        packageName: string
    ) => Promise<PackageFileInspectionOutcome>;
    inspectPackageSymbols: (configuration: unknown, packageName: string) => Promise<PackageSymbolInspectionOutcome>;
    inspectPackageSideEffects: (
        configuration: unknown,
        packageName: string
    ) => Promise<PackageSideEffectsInspectionOutcome>;
    planReleaseAgainstLatestPublished: (configuration: unknown) => Promise<ReleasePlanOutcome>;
    resolveAndLinkAll: (
        configuration: unknown,
        options?: ResolveAndLinkAllOptions
    ) => Promise<ResolveAndLinkAllOutcome>;
    packPackage: (configuration: unknown, options: PackPublicOptions) => Promise<PackOutcome>;
    packAllPackages: (configuration: unknown, options: PackAllPublicOptions) => Promise<PackAllOutcome>;
    inspectPackageTree: (configuration: unknown, packageName: string) => Promise<PackageTreeOutcome>;
};

export type ProgressBroadcaster = ProgressBroadcasterBase;
