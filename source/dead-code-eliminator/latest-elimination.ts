import type { NonEmptyDependencyGenerations } from '../directed-graph/graph.ts';
import type { BundleAnalysis, EliminationInput } from './analyzed-bundle.ts';
import { eliminationInputIdentity } from './elimination-input-identity.ts';
import { attachEliminationOutputs, collectEliminationOutputs, type EliminationOutputs } from './elimination-outputs.ts';

type AnalyzedGenerations<TInput extends EliminationInput> = NonEmptyDependencyGenerations<BundleAnalysis<TInput>>;

type LatestElimination = {
    readonly reuseOrAnalyze: <TInput extends EliminationInput>(
        generations: NonEmptyDependencyGenerations<TInput>,
        analyze: () => AnalyzedGenerations<TInput>
    ) => AnalyzedGenerations<TInput>;
    readonly forget: () => void;
};

type EliminationSnapshot = {
    readonly identity: string;
    readonly outputs: EliminationOutputs;
};

export function createLatestElimination(): LatestElimination {
    let latest: EliminationSnapshot | null = null;
    return {
        reuseOrAnalyze(generations, analyze) {
            const identity = eliminationInputIdentity(generations);
            if (latest !== null && latest.identity === identity) {
                return attachEliminationOutputs(generations, latest.outputs);
            }
            const analyzed = analyze();
            latest = identity === null ? null : { identity, outputs: collectEliminationOutputs(analyzed) };
            return analyzed;
        },
        forget() {
            latest = null;
        }
    };
}
