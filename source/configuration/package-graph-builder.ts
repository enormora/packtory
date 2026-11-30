import { hasAtLeast } from 'remeda';
import { Result } from 'true-myth';
import {
    dependencyTopologyOf,
    mapDependencyGenerations,
    type NonEmptyDependencyGenerations
} from '../directed-graph/graph.ts';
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
    readonly generations: NonEmptyDependencyGenerations<PackageWithPlan>;
};

export type ScheduledPackageGraph = {
    readonly packageGenerations: NonEmptyDependencyGenerations<PackageForBuild>;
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
    const bundleDependencies = entry.bundleDependencies.map(function (dependency) {
        return dependency.source;
    });
    const bundlePeerDependencies = entry.bundlePeerDependencies.map(function (dependency) {
        return dependency.source;
    });
    const bundleDependencyClosureNames = dependencyClosure(entry);
    const packageConfiguration = {
        ...configuration,
        bundleDependencies: bundleDependencies.map(function ({ packageName }) {
            return packageName;
        }),
        bundlePeerDependencies: bundlePeerDependencies.map(function ({ packageName }) {
            return packageName;
        }),
        bundleDependencyClosureNames: bundleDependencyClosureNames.map(function ({ packageName }) {
            return packageName;
        })
    };
    return {
        packagePlan: {
            [boundPackagePlan]: true,
            packageConfiguration,
            source,
            bundleDependencies,
            bundlePeerDependencies,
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
    return topology.andThen(function (dependencies): Result<ScheduledPackageGraph, ConfigurationIssues> {
        if (!hasAtLeast(dependencies, 1)) {
            return Result.err([ 'A package schedule requires at least one package' ]);
        }
        const generations = mapDependencyGenerations(dependencies, schedulePackage);
        return Result.ok({
            packageGenerations: mapDependencyGenerations(generations, function ({ packagePlan }) {
                return packagePlan.packageConfiguration;
            }),
            dependencyTopology: { [validatedDependencyTopology]: true, generations }
        });
    });
}
