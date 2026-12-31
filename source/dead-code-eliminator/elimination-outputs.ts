import { map, zip } from 'remeda';
import type { NonEmptyDependencyGenerations } from '../directed-graph/graph.ts';
import type { AnalyzedBundle, BundleAnalysis, EliminationInput } from './analyzed-bundle.ts';

export type EliminationOutputs = NonEmptyDependencyGenerations<AnalyzedBundle>;

export function attachEliminationOutputs<TInput extends EliminationInput>(
    generations: NonEmptyDependencyGenerations<TInput>,
    results: EliminationOutputs
): NonEmptyDependencyGenerations<BundleAnalysis<TInput>> {
    return map(zip(generations, results), function ([ inputs, bundles ]) {
        return map(zip(inputs, bundles), function ([ input, bundle ]) {
            return { input, bundle };
        });
    });
}

export function collectEliminationOutputs(
    analyzed: NonEmptyDependencyGenerations<BundleAnalysis<EliminationInput>>
): EliminationOutputs {
    return map(analyzed, function (generation) {
        return map(generation, function (entry) {
            return entry.bundle;
        });
    });
}
