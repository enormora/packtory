import { Result } from 'true-myth';
import {
    findDeclarationCompanionCandidates,
    type DeclarationCompanionCandidates
} from '../../common/declaration-companion-paths.ts';
import type { PackageWithPlan } from '../../configuration/package-graph-builder.ts';
import type { ValidConfigurationWithoutRegistryResult } from '../../configuration/validation.ts';
import { reportResolvedInputs } from '../../report/resolution-reporting.ts';
import { withFailureCapture } from '../../report/decorators.ts';
import { configurationToResolveAndLinkOptions, type ResolveAndLinkOptions } from '../map-configuration.ts';
import type { PackageProcessor } from '../package-processing/package-processor.ts';
import type { ProgressBroadcaster } from '../packtory-results.ts';
import type {
    CompletedScheduleResult,
    NonEmptyPackageGenerations,
    Scheduler as PacktoryScheduler
} from '../scheduler.ts';

type LinkedBundle = Awaited<ReturnType<PackageProcessor['resolveAndLink']>>;

type ScheduledResolution = PackageWithPlan & {
    readonly resolveOptions: ResolveAndLinkOptions;
};

export type LinkedPackage = ScheduledResolution & {
    readonly linkedBundle: LinkedBundle;
};

const completedResolution = Symbol('completed resolution');

type CompletedResolution = {
    readonly configuration: ValidConfigurationWithoutRegistryResult;
    readonly generations: NonEmptyPackageGenerations<LinkedPackage>;
};

export type LinkedPackageSchedule = {
    readonly [completedResolution]: CompletedResolution;
};

export function completedPackageResolution(schedule: LinkedPackageSchedule): CompletedResolution {
    return schedule[completedResolution];
}

type CompleteResolutionResult = Result<
    LinkedPackageSchedule,
    Extract<CompletedScheduleResult<LinkedPackage>, { readonly isErr: true; }>['error']
>;

export type PackageResolutionDependencies = {
    readonly packageProcessor: PackageProcessor;
    readonly scheduler: PacktoryScheduler;
    readonly progressBroadcaster: ProgressBroadcaster;
};

type PromotedSourcePaths = Readonly<Pick<Set<string>, 'add' | 'has'>>;

type PackagePromotions = {
    readonly sourcePaths: PromotedSourcePaths;
    readonly candidates: readonly [DeclarationCompanionCandidates, ...(readonly DeclarationCompanionCandidates[])] & {
        readonly push: (candidate: DeclarationCompanionCandidates) => number;
    };
};

function recordPromotion(
    promotionsByPackageName: Readonly<Pick<Map<string, PackagePromotions>, 'get' | 'set'>>,
    packageName: string,
    sourcePath: string
): void {
    const existing = promotionsByPackageName.get(packageName);
    if (existing?.sourcePaths.has(sourcePath) === true) {
        return;
    }
    const candidates = findDeclarationCompanionCandidates(sourcePath);
    if (candidates === undefined) {
        return;
    }
    if (existing === undefined) {
        promotionsByPackageName.set(packageName, { sourcePaths: new Set([ sourcePath ]), candidates: [ candidates ] });
    } else {
        existing.sourcePaths.add(sourcePath);
        existing.candidates.push(candidates);
    }
}

function collectPromotionsByPackageName(
    linkedGenerations: NonEmptyPackageGenerations<LinkedPackage>
): ReadonlyMap<string, PackagePromotions> {
    const promotionsByPackageName = new Map<string, PackagePromotions>();
    for (const generation of linkedGenerations) {
        for (const { linkedBundle } of generation) {
            for (const [ packageName, sourcePaths ] of linkedBundle.substitutedInputFilePathsByPackageName) {
                for (const sourcePath of sourcePaths) {
                    recordPromotion(promotionsByPackageName, packageName, sourcePath);
                }
            }
        }
    }
    return promotionsByPackageName;
}

async function resolvePackagesWithPromotions(
    dependencies: PackageResolutionDependencies,
    configuration: ValidConfigurationWithoutRegistryResult,
    promotionsByPackageName: ReadonlyMap<string, PackagePromotions>,
    emitScheduledEvents: boolean
): Promise<CompletedScheduleResult<LinkedPackage>> {
    return dependencies.scheduler.runDependencySchedule<
        LinkedPackage,
        LinkedBundle,
        ScheduledResolution,
        ValidConfigurationWithoutRegistryResult['packtoryConfiguration']
    >({
        dependencyScope: 'direct',
        configuration,
        createOptions(context) {
            const { packagePlan, completedDependencies, configuration: validated } = context;
            const resolveOptions = configurationToResolveAndLinkOptions(
                packagePlan.packageConfiguration,
                validated.packtoryConfiguration,
                completedDependencies
            );
            reportResolvedInputs(dependencies.progressBroadcaster.provider, resolveOptions);
            return { resolveOptions, packagePlan };
        },
        execute: withFailureCapture(
            dependencies.progressBroadcaster.provider,
            'resolveAndLink',
            async function (request: ScheduledResolution) {
                const { resolveOptions } = request;
                const promotions = promotionsByPackageName.get(resolveOptions.name);
                const linkedBundle = promotions === undefined
                    ? await dependencies.packageProcessor.resolveAndLink(resolveOptions)
                    : await dependencies
                        .packageProcessor
                        .resolveAndLinkWithPromotedDeclarationCompanions(resolveOptions, promotions.candidates);
                return { ...request, linkedBundle };
            },
            function ({ resolveOptions }) {
                return resolveOptions.name;
            }
        ),
        selectNext(input) {
            return input.result.linkedBundle;
        },
        emitScheduledEvents
    });
}

export async function resolvePackages(
    dependencies: PackageResolutionDependencies,
    configuration: ValidConfigurationWithoutRegistryResult
): Promise<CompleteResolutionResult> {
    const firstPassResult = await resolvePackagesWithPromotions(dependencies, configuration, new Map(), true);
    if (firstPassResult.isErr) {
        return Result.err(firstPassResult.error);
    }

    const promotionsByPackageName = collectPromotionsByPackageName(firstPassResult.value);
    const resolved = promotionsByPackageName.size === 0
        ? firstPassResult
        : await resolvePackagesWithPromotions(dependencies, configuration, promotionsByPackageName, false);
    return resolved.map(function (generations): LinkedPackageSchedule {
        return { [completedResolution]: { configuration, generations } };
    });
}
