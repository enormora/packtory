import { isNonEmpty } from '../../common/non-empty.ts';
import type { ValidConfigurationWithoutRegistryResult } from '../../configuration/validation.ts';
import { prepareScheduledEliminationInput } from '../../dead-code-eliminator/elimination-input.ts';
import type { DeadCodeEliminator } from '../../dead-code-eliminator/analyzed-bundle.ts';
import { mapDependencyGenerations, type NonEmptyDependencyGenerations } from '../../directed-graph/graph.ts';
import type { ResolvedPackageForBuild } from '../resolved-package.ts';
import type { PackageGenerations } from '../scheduler.ts';
import {
    completedPackageResolution,
    type LinkedPackage,
    type LinkedPackageSchedule
} from './package-resolution-stage.ts';

const analyzedSchedule = Symbol('analyzed schedule');

export type AnalyzedSchedule = {
    readonly configuration: ValidConfigurationWithoutRegistryResult;
    readonly generations: NonEmptyDependencyGenerations<ResolvedPackageForBuild>;
};

export type ResolvedPackageSchedule = {
    readonly [analyzedSchedule]: AnalyzedSchedule;
};

export function completedPackageAnalysis(schedule: ResolvedPackageSchedule): AnalyzedSchedule {
    return schedule[analyzedSchedule];
}

export type PackageAnalysisDependencies = {
    readonly deadCodeEliminator: DeadCodeEliminator;
};

function collectSubstitutionPublicModuleInputFilePaths(
    linkedPackages: readonly LinkedPackage[]
): ReadonlyMap<string, ReadonlySet<string>> {
    const pathsByPackageName = new Map<string, Set<string>>();
    for (const linkedPackage of linkedPackages) {
        for (
            const [ packageName, inputFilePaths ] of linkedPackage.linkedBundle.substitutedInputFilePathsByPackageName
        ) {
            const paths = pathsByPackageName.get(packageName) ?? new Set<string>();
            for (const inputFilePath of inputFilePaths) {
                paths.add(inputFilePath);
            }
            pathsByPackageName.set(packageName, paths);
        }
    }
    return pathsByPackageName;
}

function substitutionPublicModuleInputFilePathsFor(
    inputFilePathsByPackageName: ReadonlyMap<string, ReadonlySet<string>>,
    packageName: string
): ReadonlySet<string> {
    return inputFilePathsByPackageName.get(packageName) ?? new Set<string>();
}

type AnalyzedPackage = {
    readonly resolved: ResolvedPackageForBuild;
    readonly linkedBundle: LinkedPackage['linkedBundle'];
};

export async function analyzeLinkedPackages(
    dependencies: PackageAnalysisDependencies,
    linkedGenerations: NonEmptyDependencyGenerations<LinkedPackage>
): Promise<NonEmptyDependencyGenerations<AnalyzedPackage>> {
    const publicSubstitutionPathsByName = collectSubstitutionPublicModuleInputFilePaths(linkedGenerations.flat());
    const inputs = mapDependencyGenerations(linkedGenerations, function (linkedPackage) {
        return {
            linkedPackage,
            ...prepareScheduledEliminationInput(
                linkedPackage,
                substitutionPublicModuleInputFilePathsFor(
                    publicSubstitutionPathsByName,
                    linkedPackage.resolveOptions.name
                ),
                linkedPackage.resolveOptions.deadCodeElimination
            )
        };
    });
    const analyzedGenerations = await dependencies.deadCodeEliminator.eliminateGenerations(inputs);
    return mapDependencyGenerations(analyzedGenerations, function ({ input, bundle: analyzedBundle }): AnalyzedPackage {
        const { linkedPackage } = input;
        return {
            resolved: {
                analyzedBundle,
                resolveOptions: linkedPackage.resolveOptions,
                packagePlan: linkedPackage.packagePlan
            },
            linkedBundle: linkedPackage.linkedBundle
        };
    });
}

export async function analyzePartialResolution(
    dependencies: PackageAnalysisDependencies,
    linkedGenerations: PackageGenerations<LinkedPackage>
): Promise<PackageGenerations<ResolvedPackageForBuild>> {
    if (!isNonEmpty(linkedGenerations)) {
        return dependencies.deadCodeEliminator.eliminateEmptySchedule();
    }
    const analyzed = await analyzeLinkedPackages(dependencies, linkedGenerations);
    return mapDependencyGenerations(analyzed, function (analyzedPackage) {
        return analyzedPackage.resolved;
    });
}

export async function analyzeResolvedSchedule(
    dependencies: PackageAnalysisDependencies,
    linked: LinkedPackageSchedule
): Promise<ResolvedPackageSchedule> {
    const { configuration, generations } = completedPackageResolution(linked);
    const analyzed = await analyzeLinkedPackages(dependencies, generations);
    return {
        [analyzedSchedule]: {
            configuration,
            generations: mapDependencyGenerations(analyzed, function ({ resolved }) {
                return resolved;
            })
        }
    };
}
