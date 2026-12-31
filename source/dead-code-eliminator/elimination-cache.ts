import assert from 'node:assert/strict';
import { map, zip } from 'remeda';
import { z } from 'zod/mini';
import type { NonEmptyDependencyGenerations } from '../directed-graph/graph.ts';
import type { AnalyzedBundle, BundleAnalysis, EliminationInput } from './analyzed-bundle.ts';
import { captureEliminationDelta, eliminationDeltaSchema, restoreEliminationDelta } from './elimination-delta.ts';
import type { EliminationStorage } from './elimination-storage.ts';

const storedEliminationSchema = z.object({
    identity: z.string(),
    compilerInputs: z.unknown(),
    generations: z.array(z.array(eliminationDeltaSchema))
});
type StoredElimination = Readonly<z.output<typeof storedEliminationSchema>>;
type EliminationInputs = NonEmptyDependencyGenerations<EliminationInput>;
type EliminationOutputs = NonEmptyDependencyGenerations<AnalyzedBundle>;
export type ObservedElimination = {
    readonly outputs: EliminationOutputs;
    readonly inputs: unknown;
};
export type CachedEliminationRequest = {
    readonly identity: string;
    readonly generations: EliminationInputs;
    readonly observe: () => Promise<ObservedElimination>;
    readonly report: (outputs: EliminationOutputs) => void;
};
export type EliminationCache = (request: CachedEliminationRequest) => Promise<EliminationOutputs>;
type EliminationCacheDependencies = {
    readonly storage: EliminationStorage;
    readonly validate: (inputs: unknown) => Promise<boolean>;
};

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

function restoreCachedOutputs(inputs: EliminationInputs, stored: StoredElimination): EliminationOutputs | undefined {
    try {
        assert.equal(stored.generations.length, inputs.length);
        return map(inputs, function (generation, generationIndex) {
            const cached = stored.generations[generationIndex];
            assert.ok(cached?.length === generation.length);
            return map(generation, function (input, packageIndex) {
                const delta = cached[packageIndex];
                assert.ok(delta !== undefined);
                return restoreEliminationDelta(input.bundle, delta);
            });
        });
    } catch {
        return undefined;
    }
}

async function readOutputs(
    dependencies: EliminationCacheDependencies,
    request: CachedEliminationRequest
): Promise<EliminationOutputs | undefined> {
    const parsed = z.safeParse(storedEliminationSchema, await dependencies.storage.read());
    if (
        !parsed.success || parsed.data.identity !== request.identity ||
        !await dependencies.validate(parsed.data.compilerInputs)
    ) {
        return undefined;
    }
    return restoreCachedOutputs(request.generations, parsed.data);
}

export function createEliminationCache(dependencies: EliminationCacheDependencies): EliminationCache {
    return async function (request) {
        const cached = await readOutputs(dependencies, request);
        if (cached !== undefined) {
            request.report(cached);
            return cached;
        }
        const { inputs: compilerInputs, outputs } = await request.observe();
        if (compilerInputs !== null) {
            await dependencies.storage.write({
                identity: request.identity,
                compilerInputs,
                generations: zip(request.generations, outputs).map(function ([ inputs, bundles ]) {
                    return zip(inputs, bundles).map(function ([ input, output ]) {
                        return captureEliminationDelta(input.bundle, output);
                    });
                })
            });
        }
        return outputs;
    };
}
