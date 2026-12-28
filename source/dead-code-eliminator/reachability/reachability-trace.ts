import type { DeadCodeEliminationTrace, RetentionPass } from '../trace.ts';
import type { ExportGraph } from '../exports/module-export-model.ts';
import type { NeighborDiscovered } from '../../directed-graph/breadth-first-closure.ts';

type ReachabilityTraceContext = {
    readonly bundleName: string;
    readonly trace: NonNullable<DeadCodeEliminationTrace>;
    readonly pass: RetentionPass | undefined;
};

export function createReachabilityTrace(
    input: ReachabilityTraceContext,
    graph: Pick<ExportGraph, 'bindingDependencies' | 'nodes'>,
    seeds: ReadonlySet<string>
): NeighborDiscovered<string> {
    const traced = new Set(seeds);
    return function (fromBindingIdentifier, toBindingIdentifier) {
        if (graph.nodes.has(fromBindingIdentifier)) {
            return;
        }
        traced.add(fromBindingIdentifier);
        graph.bindingDependencies(toBindingIdentifier).forEach(function (target) {
            if (traced.has(target)) {
                return;
            }
            traced.add(target);
            input.pass?.recordReference(fromBindingIdentifier, target);
            input.trace.collector.record({
                type: 'edge-added',
                bundleName: input.bundleName,
                fromBindingIdentifier,
                toBindingIdentifier: target,
                reason: 'identifier-reference'
            });
        });
    };
}
