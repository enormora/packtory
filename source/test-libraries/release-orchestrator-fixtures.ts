import assert from 'node:assert';
import { validateConfiguration, type ValidConfigurationResult } from '../configuration/validation.ts';
import type { ReleaseAnalysisOrchestratorDependencies } from '../packtory/packtory-release-analysis.ts';
import type { PreparedBuildResult } from '../packtory/package-publication.ts';
import type { ResolvedPackage } from '../packtory/resolved-package.ts';
import type { Scheduler as PackageScheduler } from '../packtory/scheduler.ts';
import {
    publicationStateFixture,
    publishedReleaseArtifactsFixture,
    type PublicationFixtureOverrides
} from './published-release-artifact-fixtures.ts';
import { analyzedBundle, versionedBundleWithManifest } from './bundle-fixtures.ts';
import { createIteratingScheduler } from './iterating-scheduler.ts';
import { resolvedPackageScheduleFixture } from './resolved-package-schedule-fixtures.ts';

export type ReleaseFileCollection = ReleaseAnalysisOrchestratorDependencies['artifactsBuilder']['collectContents'];
type PackageProcessor = ReleaseAnalysisOrchestratorDependencies['packageProcessor'];
type ProgressBroadcaster = ReleaseAnalysisOrchestratorDependencies['progressBroadcaster'];

type ReleaseArtifactFile = {
    readonly content: string;
    readonly filePath: string;
    readonly isExecutable: boolean;
};

type ReleasePlanFileReader = {
    readonly checkReadability: (fileOrFolderPath: string) => Promise<{ readonly isReadable: boolean; }>;
    readonly readFile: (filePath: string) => Promise<string>;
};

type ReleaseCurrentGitHeadReader = () => Promise<string | undefined>;

type PreviousReleaseArtifactsSpecification = {
    readonly version: string;
    readonly publishedAt: Date;
    readonly gitHead?: string | undefined;
    readonly files: readonly ReleaseArtifactFile[];
};

type ResolvedPackagesOptions = {
    readonly bundleContents?: Readonly<Record<string, ResolvedPackage['analyzedBundle']['contents']>>;
    readonly defaultContents?: (packageName: string) => ResolvedPackage['analyzedBundle']['contents'];
};

export type ReleaseTestDependencies = {
    readonly artifactsBuilder: { readonly collectContents: ReleaseFileCollection; };
    readonly fileManager: ReleasePlanFileReader;
    readonly packageProcessor: PackageProcessor;
    readonly progressBroadcaster: ProgressBroadcaster;
    readonly readCurrentGitHead: ReleaseCurrentGitHeadReader;
    readonly repositoryFolder: string;
    readonly scheduler: PackageScheduler;
};

type ReleaseTestDependencySpecification = {
    readonly packageNames: readonly string[];
    readonly buildResults?: readonly PreparedBuildResult[];
    readonly collectContents?: ReleaseFileCollection;
    readonly currentGitHead?: string | undefined;
    readonly fileManager?: ReleasePlanFileReader | undefined;
    readonly packageProcessor?: PackageProcessor;
    readonly repositoryFolder?: string | undefined;
};

type ReleaseBuildOverrides = Partial<Pick<PreparedBuildResult, 'bundle' | 'extraFiles' | 'publication'>>;
type ReleasePackageOverrides = {
    readonly packageName?: string;
    readonly version?: string;
};
type BuildResultOverrides = PublicationFixtureOverrides & ReleaseBuildOverrides & ReleasePackageOverrides;

type ReleasePackageProcessorOperation = Exclude<keyof PackageProcessor, 'tryBuildAndPublish'>;
type ReleasePackageProcessorOperations = Pick<PackageProcessor, ReleasePackageProcessorOperation>;

const releaseProgressBroadcaster: ProgressBroadcaster = {
    async observe(_observer, operation) {
        return operation();
    },
    consumer: {
        off() {
            return undefined;
        },
        on() {
            return undefined;
        }
    },
    provider: {
        emit() {
            return undefined;
        },
        hasSubscribers() {
            return false;
        }
    }
};

const defaultReleasePlanFileReader: ReleasePlanFileReader = {
    async checkReadability() {
        return { isReadable: true };
    },
    async readFile() {
        return '';
    }
};

const releasePackageProcessorOperations: ReleasePackageProcessorOperations = {
    async build() {
        throw new Error('build() should not be called in release tests');
    },
    async buildAndPublish() {
        throw new Error('buildAndPublish() should not be called in release dry runs');
    },
    async publishPreparedPackage() {
        throw new Error('publishPreparedPackage() should not be called in release dry runs');
    },
    async resolveAndLink() {
        throw new Error('resolveAndLink() should not be called in release tests');
    },
    async resolveAndLinkWithPromotedDeclarationCompanions() {
        throw new Error('resolveAndLinkWithPromotedDeclarationCompanions() should not be called in release tests');
    }
};

export function validatedReleaseConfigurationFor(packageNames: readonly string[]): ValidConfigurationResult {
    const result = validateConfiguration({
        registrySettings: { authentication: { type: 'bearer-token', token: 'token' } },
        packages: packageNames.map(function (name) {
            return {
                mainPackageManifest: { type: 'module' },
                name,
                publishSettings: { access: 'public' },
                roots: { main: { javaScript: `source/${name}.js` } },
                sourcesFolder: 'source'
            };
        })
    });

    if (result.isErr) {
        assert.fail(`Expected config to validate: ${result.error.join(', ')}`);
    }

    return result.value;
}

function packageProcessorFor(
    buildResults: readonly PreparedBuildResult[],
    onMissingResult: () => never
): PackageProcessor {
    let invocation = 0;

    return {
        ...releasePackageProcessorOperations,
        async tryBuildAndPublish() {
            const result = buildResults[invocation];
            invocation += 1;
            if (result === undefined) {
                return onMissingResult();
            }

            return result;
        }
    };
}

function packageProcessorWith(buildResults: readonly PreparedBuildResult[]): PackageProcessor {
    return packageProcessorFor(buildResults, function () {
        throw new Error('Missing build result fixture');
    });
}

export function packageProcessorWithFailure(
    buildResults: readonly PreparedBuildResult[],
    failure: Error
): PackageProcessor {
    return packageProcessorFor(buildResults, function () {
        throw failure;
    });
}

export function buildResultFor(overrides: BuildResultOverrides = {}): PreparedBuildResult {
    const packageName = overrides.packageName ?? 'package-a';
    const version = overrides.version ?? '1.0.1';

    return {
        ...publicationStateFixture(overrides),
        publication: { type: 'none' },
        bundle: overrides.bundle ?? versionedBundleWithManifest({
            name: packageName,
            version,
            packageManifest: { name: packageName, version }
        }),
        extraFiles: overrides.extraFiles ?? []
    };
}

export function packageProcessorCheckingStage(expectedStage: boolean): PackageProcessor {
    return {
        ...releasePackageProcessorOperations,
        async tryBuildAndPublish(options) {
            assert.strictEqual(options.stage, expectedStage);
            return buildResultFor();
        }
    };
}

export function previousReleaseArtifactsFor(
    input: PreviousReleaseArtifactsSpecification
): ReturnType<typeof publishedReleaseArtifactsFixture> {
    return publishedReleaseArtifactsFixture({
        version: input.version,
        publishedAt: input.publishedAt,
        gitHead: input.gitHead,
        files: input.files
    });
}

export function createReleaseTestDependencies(input: ReleaseTestDependencySpecification): ReleaseTestDependencies {
    return {
        artifactsBuilder: {
            collectContents: input.collectContents ??
                function () {
                    return [];
                }
        },
        fileManager: input.fileManager ?? defaultReleasePlanFileReader,
        packageProcessor: input.packageProcessor ?? packageProcessorWith(input.buildResults ?? []),
        progressBroadcaster: releaseProgressBroadcaster,
        async readCurrentGitHead() {
            return input.currentGitHead;
        },
        repositoryFolder: input.repositoryFolder ?? '/',
        scheduler: createIteratingScheduler(input.packageNames)
    };
}

function resolvePackageContents(
    packageName: string,
    options: ResolvedPackagesOptions
): ResolvedPackage['analyzedBundle']['contents'] {
    return options.bundleContents?.[packageName] ?? options.defaultContents?.(packageName) ?? [];
}

export async function resolvedPackagesFor(
    validated: ValidConfigurationResult,
    options: ResolvedPackagesOptions = {}
): ReturnType<typeof resolvedPackageScheduleFixture> {
    return resolvedPackageScheduleFixture(validated, function (name) {
        return analyzedBundle({ name, contents: resolvePackageContents(name, options) });
    });
}
