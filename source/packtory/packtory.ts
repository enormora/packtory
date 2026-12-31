/* eslint-disable import/max-dependencies -- the packtory facade legitimately stitches together validation, resolve+link, publish, release-diff, release-analysis, pack, and report attachment */
import { Result } from 'true-myth';
import type { SymbolGenerationInspector, DeadCodeEliminator } from '../dead-code-eliminator/analyzed-bundle.ts';
import type { ArtifactsBuilder } from '../artifacts/artifacts-builder.ts';
import type { CheckRunner } from '../checks/check-runner.ts';
import type { ConfigurationIssues } from '../configuration/configuration-issues.ts';
import type { AnalysisInputScope } from '../dependency-scanner/compiler-input-validator.ts';
import {
    validateConfiguration,
    validateConfigurationWithoutRegistry,
    type ValidConfigurationResult,
    type ValidConfigurationWithoutRegistryResult
} from '../configuration/validation.ts';
import type { FileManager } from '../file-manager/file-manager.ts';
import type { PackEmitter } from '../pack-emitter/pack-emitter.ts';
import type { VendorMaterializer } from '../vendor-materializer/vendor-materializer.ts';
import type { VersionManager } from '../version-manager/manager.ts';
import type { CurrentGitHeadReader } from '../git/current-git-head.ts';
import { createInspectPackageSymbolsValidated } from './packtory-package-symbols.ts';
import { createAnalyzeReleaseAgainstLatestPublishedValidated } from './packtory-release-analysis.ts';
import { createDiffAgainstLatestPublishedValidated } from './packtory-release-diff.ts';
import { createInspectPackageDependenciesValidated } from './packtory-package-dependencies.ts';
import { createInspectPackageFilesValidated } from './packtory-package-files.ts';
import { createInspectPackageSideEffectsValidated } from './packtory-package-side-effects.ts';
import { createInspectPackageTreeValidated } from './packtory-package-tree.ts';
import { createPlanReleaseAgainstLatestPublishedValidated } from './packtory-release-plan.ts';
import { createRunPackAllValidated, createRunPackValidated } from './packtory-pack.ts';
import {
    attachAggregator,
    emitEffectiveConfigurationPerPackage,
    maybeAttachAggregator,
    type RequiredReportAttachment
} from './report-attachment.ts';
import {
    createFlatPackageResolver,
    createResolveAndLinkAllValidated,
    resolvePublicPackages
} from './packtory-resolve.ts';
import { createRunBuildAndPublishValidated } from './packtory-publish.ts';
import { configurationError, type ConfigurationError } from './operation-failures.ts';
import {
    createReleaseAnalysisOutcome,
    createPackAllOutcome,
    createPackOutcome,
    createPackageDependencyInspectionOutcome,
    createPackageFileInspectionOutcome,
    createPackageSideEffectsInspectionOutcome,
    createPackageTreeOutcome,
    createReleasePlanOutcome,
    createPublishAllOutcome,
    createReleaseDiffAllOutcome,
    createResolveAndLinkAllOutcome,
    type BuildAndPublishAllOptions,
    type BuildReport,
    type PackageTreeOutcome,
    type PackAllOutcome,
    type PackAllPublicOptions,
    type PackOutcome,
    type PackPublicOptions,
    type Packtory as PacktoryBase,
    type ProgressBroadcaster,
    type PublishAllOutcome,
    type PublishAllResult,
    type ResolveAndLinkAllOptions,
    type ResolveAndLinkAllOutcome
} from './packtory-results.ts';
import type { PackageProcessor } from './package-processing/package-processor.ts';
import type { Scheduler as PacktoryScheduler } from './scheduler.ts';
import type { VersionSourceResolver } from './map-configuration.ts';

export type Packtory = PacktoryBase;

export type PacktoryDependencies = {
    readonly withAnalysisInputs: AnalysisInputScope;
    readonly packageProcessor: PackageProcessor;
    readonly scheduler: PacktoryScheduler;
    readonly deadCodeEliminator: DeadCodeEliminator;
    readonly inspectSymbols: SymbolGenerationInspector;
    readonly progressBroadcaster: ProgressBroadcaster;
    readonly artifactsBuilder: Pick<ArtifactsBuilder, 'collectContents'>;
    readonly fileManager: Pick<FileManager, 'checkDirectory' | 'checkReadability' | 'readFile'>;
    readonly repositoryFolder: string;
    readonly versionManager: VersionManager;
    readonly runChecks: CheckRunner;
    readonly packEmitter: PackEmitter;
    readonly vendorMaterializer: VendorMaterializer;
    readonly readCurrentGitHead: CurrentGitHeadReader;
    readonly resolveVersionSource?: VersionSourceResolver | undefined;
};

type ValidatedRunners = {
    readonly resolveAndLinkAllValidated: ReturnType<typeof createResolveAndLinkAllValidated>;
    readonly runBuildAndPublishValidated: ReturnType<typeof createRunBuildAndPublishValidated>;
    readonly diffAgainstLatestPublishedValidated: ReturnType<typeof createDiffAgainstLatestPublishedValidated>;
    readonly analyzeReleaseAgainstLatestPublishedValidated: ReturnType<
        typeof createAnalyzeReleaseAgainstLatestPublishedValidated
    >;
    readonly planReleaseAgainstLatestPublishedValidated: ReturnType<
        typeof createPlanReleaseAgainstLatestPublishedValidated
    >;
    readonly runPackValidated: ReturnType<typeof createRunPackValidated>;
    readonly runPackAllValidated: ReturnType<typeof createRunPackAllValidated>;
    readonly inspectPackageDependenciesValidated: ReturnType<typeof createInspectPackageDependenciesValidated>;
    readonly inspectPackageFilesValidated: ReturnType<typeof createInspectPackageFilesValidated>;
    readonly inspectPackageSymbolsValidated: ReturnType<typeof createInspectPackageSymbolsValidated>;
    readonly inspectPackageSideEffectsValidated: ReturnType<typeof createInspectPackageSideEffectsValidated>;
    readonly inspectPackageTreeValidated: ReturnType<typeof createInspectPackageTreeValidated>;
};

function createValidatedRunners(dependencies: PacktoryDependencies): ValidatedRunners {
    return {
        resolveAndLinkAllValidated: createResolveAndLinkAllValidated(dependencies),
        runBuildAndPublishValidated: createRunBuildAndPublishValidated(dependencies),
        diffAgainstLatestPublishedValidated: createDiffAgainstLatestPublishedValidated(dependencies),
        analyzeReleaseAgainstLatestPublishedValidated: createAnalyzeReleaseAgainstLatestPublishedValidated(
            dependencies
        ),
        planReleaseAgainstLatestPublishedValidated: createPlanReleaseAgainstLatestPublishedValidated(dependencies),
        runPackValidated: createRunPackValidated(dependencies),
        runPackAllValidated: createRunPackAllValidated(dependencies),
        inspectPackageDependenciesValidated: createInspectPackageDependenciesValidated(dependencies),
        inspectPackageFilesValidated: createInspectPackageFilesValidated(dependencies),
        inspectPackageSymbolsValidated: createInspectPackageSymbolsValidated(dependencies),
        inspectPackageSideEffectsValidated: createInspectPackageSideEffectsValidated(dependencies),
        inspectPackageTreeValidated: createInspectPackageTreeValidated(dependencies)
    };
}

type Reporting<TReport> = {
    readonly run: <T>(operation: () => Promise<T> | T) => Promise<T>;
    readonly getReport: () => TReport;
};

type InspectPackageTreeInput = {
    readonly configuration: unknown;
    readonly inspectPackageTreeValidated: ReturnType<typeof createInspectPackageTreeValidated>;
    readonly packageName: string;
    readonly reporting: RequiredReportAttachment;
    readonly resolveAndLinkAllValidated: ReturnType<typeof createFlatPackageResolver>;
};

type PackAllPackagesInput = {
    readonly configuration: unknown;
    readonly options: PackAllPublicOptions;
    readonly runPackAllValidated: ReturnType<typeof createRunPackAllValidated>;
    readonly resolveAndLinkAllValidated: ReturnType<typeof createFlatPackageResolver>;
};

function configurationFailure(issues: ConfigurationIssues): Result<never, ConfigurationError> {
    return Result.err(configurationError(issues));
}

function ensureAuthenticationConfiguredForRealPublish(
    validated: ValidConfigurationResult,
    options: BuildAndPublishAllOptions
): Result<ValidConfigurationResult, PublishAllResult> {
    if (options.dryRun || validated.packtoryConfiguration.registrySettings?.authentication !== undefined) {
        return Result.ok(validated);
    }
    return Result.err(configurationFailure([
        'registrySettings.authentication must be configured to publish; ' +
        'run with dryRun=true to skip the registry write.'
    ]));
}

type ReportedOperationArguments<TValidated, TResult, TReport, TOutcome> = {
    readonly configuration: unknown;
    readonly attachReporting: () => Reporting<TReport>;
    readonly validate: (configuration: unknown) => Result<TValidated, ConfigurationIssues>;
    readonly runValidated: (validated: TValidated) => Promise<TResult>;
    readonly createValidationErrorResult: (issues: ConfigurationIssues) => TResult;
    readonly createOutcome: (result: TResult, getReport: () => TReport) => TOutcome;
};

async function createReportedOutcome<TValidated, TResult, TReport, TOutcome>(
    operation: ReportedOperationArguments<TValidated, TResult, TReport, TOutcome>,
    getReport: () => TReport
): Promise<TOutcome> {
    const validation = operation.validate(operation.configuration);
    const result = validation.isErr
        ? operation.createValidationErrorResult(validation.error)
        : await operation.runValidated(validation.value);

    return operation.createOutcome(result, getReport);
}

async function runReportedOperation<TValidated, TResult, TReport, TOutcome>(
    operation: ReportedOperationArguments<TValidated, TResult, TReport, TOutcome>
): Promise<TOutcome> {
    const reporting = operation.attachReporting();
    return reporting.run(async function () {
        return createReportedOutcome(operation, reporting.getReport);
    });
}

async function inspectPackageTreeWithReport(input: InspectPackageTreeInput): Promise<PackageTreeOutcome> {
    const validation = validateConfigurationWithoutRegistry(input.configuration);
    if (validation.isErr) {
        return createPackageTreeOutcome(configurationFailure(validation.error));
    }

    const result = await input.inspectPackageTreeValidated(
        validation.value,
        input.packageName,
        input.resolveAndLinkAllValidated
    );
    return createPackageTreeOutcome(result.map(function (tree) {
        return { ...tree, entries: input.reporting.decoratePackageArtifacts(tree.packageName, tree.entries) };
    }));
}

async function packAllPackagesWithValidation(input: PackAllPackagesInput): Promise<PackAllOutcome> {
    const validation = validateConfigurationWithoutRegistry(input.configuration);
    if (validation.isErr) {
        return createPackAllOutcome(configurationFailure(validation.error));
    }

    const result = await input.runPackAllValidated(
        validation.value,
        input.options,
        input.resolveAndLinkAllValidated
    );
    return createPackAllOutcome(result);
}

async function inspectConfiguredPackage<TValue, TFailure, TOutcome>(
    inspect: (
        configuration: ValidConfigurationWithoutRegistryResult,
        packageName: string
    ) => Promise<Result<TValue, TFailure>>,
    createOutcome: (result: Result<NoInfer<TValue>, ConfigurationError | NoInfer<TFailure>>) => TOutcome,
    configuration: unknown,
    packageName: string
): Promise<TOutcome> {
    const validation = validateConfigurationWithoutRegistry(configuration);
    const result = validation.isErr
        ? configurationFailure(validation.error)
        : await inspect(validation.value, packageName);
    return createOutcome(result);
}

function createPackageInspector<TValue, TFailure, TOutcome>(
    inspect: (
        configuration: ValidConfigurationWithoutRegistryResult,
        packageName: string
    ) => Promise<Result<TValue, TFailure>>,
    createOutcome: (result: Result<NoInfer<TValue>, ConfigurationError | NoInfer<TFailure>>) => TOutcome
): (configuration: unknown, packageName: string) => Promise<TOutcome> {
    return (inspectConfiguredPackage<TValue, TFailure, TOutcome>).bind(undefined, inspect, createOutcome);
}

export function createPacktory(dependencies: PacktoryDependencies): Packtory {
    const {
        resolveAndLinkAllValidated,
        runBuildAndPublishValidated,
        diffAgainstLatestPublishedValidated,
        analyzeReleaseAgainstLatestPublishedValidated,
        planReleaseAgainstLatestPublishedValidated,
        runPackValidated,
        runPackAllValidated,
        inspectPackageDependenciesValidated,
        inspectPackageFilesValidated,
        inspectPackageSymbolsValidated,
        inspectPackageSideEffectsValidated,
        inspectPackageTreeValidated
    } = createValidatedRunners(dependencies);
    const resolveFlatPackages = createFlatPackageResolver(resolveAndLinkAllValidated);

    async function resolveAndLinkAllPublic(
        configuration: unknown,
        options?: ResolveAndLinkAllOptions
    ): Promise<ResolveAndLinkAllOutcome> {
        return runReportedOperation({
            configuration,
            attachReporting() {
                return maybeAttachAggregator(dependencies.progressBroadcaster, options?.collectReport);
            },
            validate: validateConfigurationWithoutRegistry,
            async runValidated(validated) {
                return resolvePublicPackages(resolveAndLinkAllValidated, validated);
            },
            createValidationErrorResult: configurationFailure,
            createOutcome: createResolveAndLinkAllOutcome
        });
    }

    async function buildAndPublishAllPublic(
        configuration: unknown,
        options: BuildAndPublishAllOptions
    ): Promise<PublishAllOutcome> {
        return runReportedOperation({
            configuration,
            attachReporting() {
                return maybeAttachAggregator(dependencies.progressBroadcaster, options.collectReport);
            },
            validate: validateConfiguration,
            async runValidated(validated) {
                const guarded = ensureAuthenticationConfiguredForRealPublish(validated, options);
                if (guarded.isErr) {
                    return guarded.error;
                }
                emitEffectiveConfigurationPerPackage(
                    dependencies.progressBroadcaster,
                    guarded.value.packtoryConfiguration
                );
                return runBuildAndPublishValidated(guarded.value, options, resolveAndLinkAllValidated);
            },
            createValidationErrorResult: configurationFailure,
            createOutcome: createPublishAllOutcome
        });
    }

    async function packPackagePublic(configuration: unknown, options: PackPublicOptions): Promise<PackOutcome> {
        const validation = validateConfigurationWithoutRegistry(configuration);
        if (validation.isErr) {
            return createPackOutcome(configurationFailure(validation.error));
        }

        const result = await runPackValidated(validation.value, options, resolveFlatPackages);
        return createPackOutcome(result);
    }

    async function inspectPackageTreePublic(configuration: unknown, packageName: string): Promise<PackageTreeOutcome> {
        const reporting = attachAggregator(dependencies.progressBroadcaster);
        return reporting.run(async function () {
            return inspectPackageTreeWithReport({
                configuration,
                inspectPackageTreeValidated,
                packageName,
                reporting,
                resolveAndLinkAllValidated: resolveFlatPackages
            });
        });
    }

    function createReportedReleaseOperation<TValue, TFailure, TOutcome>(
        run: (
            configuration: ValidConfigurationResult,
            resolvePackages: typeof resolveAndLinkAllValidated
        ) => Promise<Result<TValue, TFailure>>,
        createOutcome: (
            result: Result<NoInfer<TValue>, ConfigurationError | NoInfer<TFailure>>,
            getReport: () => BuildReport
        ) => TOutcome
    ): (configuration: unknown) => Promise<TOutcome> {
        return async function (configuration) {
            return runReportedOperation({
                configuration,
                attachReporting() {
                    return attachAggregator(dependencies.progressBroadcaster);
                },
                validate: validateConfiguration,
                async runValidated(validated): Promise<Result<TValue, ConfigurationError | TFailure>> {
                    emitEffectiveConfigurationPerPackage(
                        dependencies.progressBroadcaster,
                        validated.packtoryConfiguration
                    );
                    return run(validated, resolveAndLinkAllValidated);
                },
                createValidationErrorResult: configurationFailure,
                createOutcome
            });
        };
    }

    return {
        analyzeReleaseAgainstLatestPublished: createReportedReleaseOperation(
            analyzeReleaseAgainstLatestPublishedValidated,
            createReleaseAnalysisOutcome
        ),
        buildAndPublishAll: buildAndPublishAllPublic,
        diffAgainstLatestPublished: createReportedReleaseOperation(
            diffAgainstLatestPublishedValidated,
            createReleaseDiffAllOutcome
        ),
        async inspectPackageDependencies(configuration, packageName) {
            return inspectConfiguredPackage(
                inspectPackageDependenciesValidated,
                createPackageDependencyInspectionOutcome,
                configuration,
                packageName
            );
        },
        inspectPackageFiles: createPackageInspector(inspectPackageFilesValidated, createPackageFileInspectionOutcome),
        inspectPackageSymbols: createPackageInspector(inspectPackageSymbolsValidated, function (result) {
            return { result };
        }),
        async inspectPackageSideEffects(configuration, packageName) {
            return inspectConfiguredPackage(
                inspectPackageSideEffectsValidated,
                createPackageSideEffectsInspectionOutcome,
                configuration,
                packageName
            );
        },
        planReleaseAgainstLatestPublished: createReportedReleaseOperation(
            planReleaseAgainstLatestPublishedValidated,
            createReleasePlanOutcome
        ),
        resolveAndLinkAll: resolveAndLinkAllPublic,
        packPackage: packPackagePublic,
        async packAllPackages(configuration, options) {
            return packAllPackagesWithValidation({
                configuration,
                options,
                runPackAllValidated,
                resolveAndLinkAllValidated: resolveFlatPackages
            });
        },
        inspectPackageTree: inspectPackageTreePublic
    };
}
