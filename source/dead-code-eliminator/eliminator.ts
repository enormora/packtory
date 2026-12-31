import {
    mapDependencyGenerations,
    type DependencyGenerations,
    type NonEmptyDependencyGenerations
} from '../directed-graph/graph.ts';
import type { ProgressBroadcastProvider } from '../progress/progress-broadcaster.ts';
import { isNonEmpty } from '../common/non-empty.ts';
import type {
    AnalyzedBundle,
    BundleAnalysis,
    DeadCodeEliminator,
    EliminateBundle,
    EliminationInput,
    SymbolEliminationInspector,
    SymbolGenerationInspector
} from './analyzed-bundle.ts';
import { createBundleAnalysis } from './bundle-analysis.ts';
import { maybeEmitElimination } from './elimination-emitter.ts';
import { createLatestElimination } from './latest-elimination.ts';
import { loadBundle, loadBundleForSymbolInspection, type CreateProject } from './load-bundle.ts';
import { createSymbolRetention, inspectBundleSymbols } from './symbol-inspection.ts';
import type { DeadCodeEliminationTrace } from './trace.ts';

export type DeadCodeEliminatorDependencies = {
    readonly createProject: CreateProject;
    readonly progressBroadcaster: ProgressBroadcastProvider;
    readonly trace: DeadCodeEliminationTrace;
};

export type InspectableDeadCodeEliminator = DeadCodeEliminator & {
    readonly eliminateBundle: EliminateBundle;
    readonly eliminate: (inputs: readonly EliminationInput[]) => Promise<readonly AnalyzedBundle[]>;
    readonly inspectSymbols: SymbolEliminationInspector;
    readonly inspectSymbolGenerations: SymbolGenerationInspector;
    readonly eliminateWithInputs: <TInput extends EliminationInput>(
        inputs: readonly TInput[]
    ) => Promise<readonly BundleAnalysis<TInput>[]>;
};

function singletonGenerations<T>(inputs: readonly T[]): DependencyGenerations<T> {
    return inputs.map(function (input) {
        return [ input ] as const;
    });
}

function emitBundleAnalyses(
    progressBroadcaster: ProgressBroadcastProvider,
    analyzed: DependencyGenerations<BundleAnalysis<EliminationInput>>
): void {
    maybeEmitElimination(
        progressBroadcaster,
        analyzed.flat().map(function ({ input, bundle }) {
            return [ input.bundle, bundle ];
        })
    );
}

function analyzeInputs<TInput extends EliminationInput>(
    dependencies: DeadCodeEliminatorDependencies,
    generations: NonEmptyDependencyGenerations<TInput>
): NonEmptyDependencyGenerations<BundleAnalysis<TInput>> {
    const { createProject, trace } = dependencies;
    const loaded = mapDependencyGenerations(generations, function (input) {
        return loadBundle(createProject, input, trace);
    });
    const analyze = createBundleAnalysis(loaded.flat(), trace);
    return mapDependencyGenerations(loaded, function (entry) {
        return { input: entry.input, bundle: analyze(entry) };
    });
}

export function createDeadCodeEliminator(dependencies: DeadCodeEliminatorDependencies): InspectableDeadCodeEliminator {
    const { createProject, progressBroadcaster, trace } = dependencies;
    const latestElimination = createLatestElimination();

    async function eliminateGenerations<TInput extends EliminationInput>(
        generations: NonEmptyDependencyGenerations<TInput>
    ): Promise<NonEmptyDependencyGenerations<BundleAnalysis<TInput>>> {
        const analyze = function (): NonEmptyDependencyGenerations<BundleAnalysis<TInput>> {
            return analyzeInputs(dependencies, generations);
        };
        const analyzed = trace === undefined
            ? latestElimination.reuseOrAnalyze(generations, analyze)
            : analyze();
        emitBundleAnalyses(progressBroadcaster, analyzed);
        return analyzed;
    }

    function eliminateEmptySchedule(): readonly [] {
        maybeEmitElimination(progressBroadcaster, []);
        latestElimination.forget();
        return [];
    }

    const eliminateWithInputs: InspectableDeadCodeEliminator['eliminateWithInputs'] = async function (inputs) {
        const generations = singletonGenerations(inputs);
        if (!isNonEmpty(generations)) {
            return eliminateEmptySchedule();
        }
        const analyzed = await eliminateGenerations(generations);
        return analyzed.flat();
    };

    const inspectSymbolGenerations: SymbolGenerationInspector = async function (generations) {
        const retention = createSymbolRetention();
        const inspectionTrace = {
            retention,
            collector: {
                record(event: Parameters<NonNullable<DeadCodeEliminationTrace>['collector']['record']>[0]) {
                    trace?.collector.record(event);
                }
            }
        };
        const snapshots = mapDependencyGenerations(generations, function (input) {
            return loadBundleForSymbolInspection(createProject, input, inspectionTrace);
        });
        const analyze = createBundleAnalysis(
            snapshots.flat().map(function (snapshot) {
                return snapshot.loaded;
            }),
            inspectionTrace
        );
        const analyzed = mapDependencyGenerations(snapshots, function (snapshot) {
            return { snapshot, bundle: analyze(snapshot.loaded) };
        });
        maybeEmitElimination(
            progressBroadcaster,
            analyzed.flat().map(function ({ snapshot, bundle }) {
                return [ snapshot.loaded.input.bundle, bundle ];
            })
        );
        return mapDependencyGenerations(analyzed, function ({ snapshot, bundle }) {
            return {
                input: snapshot.loaded.input,
                ...inspectBundleSymbols(
                    snapshot.loaded.input.deadCodeElimination.enabled,
                    snapshot.locations,
                    bundle,
                    retention.pathsForPackage(bundle.name)
                )
            };
        });
    };

    return {
        async eliminateBundle(input) {
            const analyzed = await eliminateGenerations([ [ input ] ]);
            return analyzed[0][0].bundle;
        },
        eliminateWithInputs,
        eliminateGenerations,
        eliminateEmptySchedule,
        inspectSymbolGenerations,
        async eliminate(inputs) {
            const analyzed = await eliminateWithInputs(inputs);
            return analyzed.map(function (entry) {
                return entry.bundle;
            });
        },
        async inspectSymbols(inputs) {
            const generations = singletonGenerations(inputs);
            if (!isNonEmpty(generations)) {
                maybeEmitElimination(progressBroadcaster, []);
                return [];
            }
            const inspected = await inspectSymbolGenerations(generations);
            return inspected.flat();
        }
    };
}
