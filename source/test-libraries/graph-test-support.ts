import type { Result } from 'true-myth';
import type { ConfigurationIssues } from '../configuration/configuration-issues.ts';
import { bindPackageDependencies } from '../configuration/dependency-existence-validation.ts';
import { dependencyTopologyOf, mapDependencyGenerations, type DependencyGenerations } from '../directed-graph/graph.ts';

export type GraphSchedule = Result<DependencyGenerations<string>, ConfigurationIssues>;

export function scheduleGraph(dependencies: Readonly<Record<string, readonly string[]>>): GraphSchedule {
    const entries = Object.entries(dependencies).map(function ([ name, bundleDependencies ]) {
        return { name, bundleDependencies };
    });
    return bindPackageDependencies(entries).andThen(function ({ packages }) {
        return dependencyTopologyOf(packages, function (entry) {
            return entry.dependencies;
        }, function ({ source }) {
            return source.packageName;
        })
            .map(function (generations) {
                return mapDependencyGenerations(generations, function ({ source }) {
                    return source.packageName;
                });
            });
    });
}
