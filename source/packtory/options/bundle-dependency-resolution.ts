import { map } from 'remeda';
import type { PackageForBuild } from '../../configuration/configuration.ts';
import type {
    PackageDependencyPlan,
    PackageDependencySource,
    PackageDependencyTopology,
    PackageWithPlan
} from '../../configuration/package-graph-builder.ts';
import type { DependencyGenerations } from '../../directed-graph/graph.ts';

export type ResolvedBundleDependencies<TBundle> = {
    readonly bundleDependencies: readonly TBundle[];
    readonly bundlePeerDependencies: readonly TBundle[];
};

export type CompletedBundleDependencies<TBundle> = ResolvedBundleDependencies<TBundle> & {
    readonly bundleDependencyClosure: readonly TBundle[];
};

type ReceiveDependency<TBundle> = (bundle: TBundle) => void;
type DirectDependencyGroup = keyof ResolvedBundleDependencies<unknown>;
type DependencyGroup = DirectDependencyGroup | 'bundleDependencyClosureNames';
type BindDependencyGroup<TBundle, TGroup extends DependencyGroup = DependencyGroup> = (
    group: TGroup
) => () => readonly TBundle[];

type BindDependencyGroups<TBundle, TDependencies> = (
    bindGroup: BindDependencyGroup<TBundle>
) => () => TDependencies;

export type ScheduledEntry<TEntry, TBundle, TDependencies> = {
    readonly entry: TEntry;
    readonly packagePlan: PackageDependencyPlan;
    readonly completedDependencies: () => TDependencies;
    readonly complete: (bundle: TBundle) => void;
};

function bindDependencyGroup<TBundle>(
    sources: readonly PackageDependencySource[],
    receiversFor: (source: PackageDependencySource) => ReceiveDependency<TBundle>[]
): () => readonly TBundle[] {
    const completed: Record<number, TBundle> = {};
    for (const [ index, source ] of sources.entries()) {
        receiversFor(source).push(function (bundle) {
            completed[index] = bundle;
        });
    }
    return function () {
        return Object.values(completed);
    };
}

function bindDirectDependencyGroups<TBundle>(
    bindGroup: BindDependencyGroup<TBundle, DirectDependencyGroup>
): () => ResolvedBundleDependencies<TBundle> {
    const direct = bindGroup('bundleDependencies');
    const peers = bindGroup('bundlePeerDependencies');
    return function () {
        return { bundleDependencies: direct(), bundlePeerDependencies: peers() };
    };
}

function bindCompletedDependencyGroups<TBundle>(
    bindGroup: BindDependencyGroup<TBundle>
): () => CompletedBundleDependencies<TBundle> {
    const directDependencies = bindDirectDependencyGroups(bindGroup);
    const closure = bindGroup('bundleDependencyClosureNames');
    return function () {
        return { ...directDependencies(), bundleDependencyClosure: closure() };
    };
}

function bindKnownSchedule<TRow extends PackageWithPlan, TEntry, TBundle, TDependencies>(
    generations: DependencyGenerations<TRow>,
    selectEntry: (row: TRow) => TEntry,
    bindGroups: BindDependencyGroups<TBundle, TDependencies>
): DependencyGenerations<ScheduledEntry<TEntry, TBundle, TDependencies>> {
    const receiversBySource = new Map<PackageDependencySource, ReceiveDependency<TBundle>[]>();
    function receiversFor(source: PackageDependencySource): ReceiveDependency<TBundle>[] {
        const known = receiversBySource.get(source);
        if (known !== undefined) {
            return known;
        }
        const receivers: ReceiveDependency<TBundle>[] = [];
        receiversBySource.set(source, receivers);
        return receivers;
    }

    return generations.map(function (generation) {
        return map(generation, function (row): ScheduledEntry<TEntry, TBundle, TDependencies> {
            const { packagePlan } = row;
            const { source } = packagePlan;
            const receivers = receiversFor(source);
            const completedDependencies = bindGroups(function (group) {
                return bindDependencyGroup(packagePlan[group], receiversFor);
            });
            return {
                entry: selectEntry(row),
                packagePlan,
                completedDependencies,
                complete(bundle) {
                    for (const receive of receivers) {
                        receive(bundle);
                    }
                }
            };
        });
    });
}

export function bindValidatedDirectSchedule<TBundle>(
    topology: PackageDependencyTopology
): DependencyGenerations<ScheduledEntry<PackageForBuild, TBundle, ResolvedBundleDependencies<TBundle>>> {
    return bindKnownSchedule<
        PackageWithPlan,
        PackageForBuild,
        TBundle,
        ResolvedBundleDependencies<TBundle>
    >(
        topology.generations,
        function (planned) {
            return planned.packagePlan.packageConfiguration;
        },
        bindDirectDependencyGroups
    );
}

export function bindPublicationDependencySchedule<TEntry extends PackageWithPlan, TBundle>(
    generations: DependencyGenerations<TEntry>
): DependencyGenerations<ScheduledEntry<TEntry, TBundle, CompletedBundleDependencies<TBundle>>> {
    return bindKnownSchedule<TEntry, TEntry, TBundle, CompletedBundleDependencies<TBundle>>(
        generations,
        function (entry) {
            return entry;
        },
        bindCompletedDependencyGroups
    );
}
