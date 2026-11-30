import type { Result } from 'true-myth';
import { dependencyTopologyOf, mapDependencyGenerations, type DependencyGenerations } from '../directed-graph/graph.ts';
import type { ConfigurationIssues } from './configuration-issues.ts';
import type { PackageBeforeScheduling, PackageForBuild } from './configuration.ts';
import type { BoundPackageDependencies, PackageDependencyRoster } from './dependency-existence-validation.ts';

type PackageNode = BoundPackageDependencies<PackageBeforeScheduling>;
export type PackageDependencySource = PackageNode['source'];

const validatedDependencyTopology = Symbol('validated dependency topology');
const boundPackagePlan = Symbol('bound package plan');

export type PackageDependencyPlan = {
    readonly [boundPackagePlan]: true;
    readonly packageConfiguration: PackageForBuild;
    readonly source: PackageDependencySource;
    readonly bundleDependencies: readonly PackageDependencySource[];
    readonly bundlePeerDependencies: readonly PackageDependencySource[];
    readonly bundleDependencyClosureNames: readonly PackageDependencySource[];
};

export type PackageWithPlan = {
    readonly packagePlan: PackageDependencyPlan;
};

export type PackageDependencyTopology = {
    readonly [validatedDependencyTopology]: true;
    readonly generations: DependencyGenerations<PackageWithPlan>;
};

export type ScheduledPackageGraph = {
    readonly packageGenerations: DependencyGenerations<PackageForBuild>;
    readonly dependencyTopology: PackageDependencyTopology;
};

function declaredPrerequisites(entry: PackageNode): readonly PackageNode[] {
    const from = entry.source.packageName;
    const seen = new Set<PackageNode>();
    for (const dependency of entry.dependencies) {
        if (seen.has(dependency)) {
            throw new Error(`Edge from "${from}" to "${dependency.source.packageName}" already exists`);
        }
        seen.add(dependency);
    }
    return entry.dependencies;
}

function dependencyClosure(entry: PackageNode): readonly PackageDependencySource[] {
    const dependencies = new Set(entry.dependencies);
    dependencies.forEach(function (dependency) {
        for (const transitiveDependency of dependency.dependencies) {
            dependencies.add(transitiveDependency);
        }
    });
    return Array.from(dependencies, function ({ source }) {
        return source;
    });
}

function schedulePackage(entry: PackageNode): PackageWithPlan {
    const { configuration, source } = entry;
    const bundleDependencyClosureNames = dependencyClosure(entry);
    const packageConfiguration = {
        ...configuration,
        bundleDependencies: configuration.bundleDependencies ?? [],
        bundlePeerDependencies: configuration.bundlePeerDependencies ?? [],
        bundleDependencyClosureNames: bundleDependencyClosureNames.map(function ({ packageName }) {
            return packageName;
        })
    };
    return {
        packagePlan: {
            [boundPackagePlan]: true,
            packageConfiguration,
            source,
            bundleDependencies: entry.bundleDependencies.map(function (dependency) {
                return dependency.source;
            }),
            bundlePeerDependencies: entry.bundlePeerDependencies.map(function (dependency) {
                return dependency.source;
            }),
            bundleDependencyClosureNames
        }
    };
}

export function schedulePackageGenerations(
    roster: PackageDependencyRoster<PackageBeforeScheduling>
): Result<ScheduledPackageGraph, ConfigurationIssues> {
    const topology = dependencyTopologyOf(roster.packages, declaredPrerequisites, function ({ source }) {
        return source.packageName;
    });
    return topology.map(function (dependencies) {
        const generations = mapDependencyGenerations(dependencies, schedulePackage);
        return {
            packageGenerations: mapDependencyGenerations(generations, function ({ packagePlan }) {
                return packagePlan.packageConfiguration;
            }),
            dependencyTopology: { [validatedDependencyTopology]: true, generations }
        };
    });
}
