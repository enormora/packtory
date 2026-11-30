import type { Except } from 'type-fest';
import { breadthFirstClosure, type ExpandNeighbors } from '../../directed-graph/breadth-first-closure.ts';
import { bindArtifactModuleReferences } from '../artifact-module-reference-contract.ts';
import type { ExternalSeeds } from '../cross-bundle/seed-store.ts';
import { createExportGraph, type ExportGraph } from '../exports/export-graph.ts';
import type { SideEffectClassifier } from '../side-effect-classifier.ts';
import { createReachabilityTrace } from './reachability-trace.ts';
import {
    buildDeclarationNodeIndex,
    buildNodeByIdentifier,
    classifyFileBindings,
    type DeclarationNodeIndex,
    type FileBindings
} from './binding-identifier.ts';
import { collectIdentifierTargets, survivingDeclarationExports } from './identifier-target-collector.ts';
import { gatherLocalSeeds, type LocalSeedGatheringInput } from './local-seed-gathering.ts';

type ClassifiedReachabilityInput = Except<LocalSeedGatheringInput, 'declarationIndex'>;

export type ReachabilityInput = Except<ClassifiedReachabilityInput, 'files'> & {
    readonly files: readonly FileBindings[];
    readonly classifySideEffects: SideEffectClassifier;
};

export type ReachabilityIndex = {
    readonly localReachable: ReadonlySet<string>;
    readonly resolveWith: (externalSeeds: ExternalSeeds | undefined) => ReachabilityResult;
};

type ReachabilityResult = {
    readonly bindings: ReadonlySet<string>;
    readonly exports: ReadonlyMap<string, ReadonlySet<string>>;
};

const emptyStringSet: ReadonlySet<string> = new Set<string>();
type BindingGraph = {
    readonly declarationIndex: DeclarationNodeIndex;
    readonly exportGraph: ExportGraph;
    readonly expand: ExpandNeighbors<string>;
    readonly bindingTargets: (reachable: ReadonlySet<string>) => ReadonlySet<string>;
};

function createBindingGraph(
    input: ClassifiedReachabilityInput,
    observedBindings: ReadonlySet<string> | undefined
): BindingGraph {
    const declarationIndex = buildDeclarationNodeIndex(input.files);
    const exportGraph = createExportGraph({
        files: input.files,
        publicPaths: input.entryPointFilePaths,
        observedBindings
    });
    const nodeByIdentifier = buildNodeByIdentifier(input.files);
    return {
        declarationIndex,
        exportGraph,
        expand(identifier) {
            const exportTargets = exportGraph.nodes.get(identifier);
            if (exportTargets !== undefined) {
                return exportTargets();
            }
            const node = nodeByIdentifier.get(identifier);
            return node === undefined ? emptyStringSet : collectIdentifierTargets(node, declarationIndex, exportGraph);
        },
        bindingTargets(reachable) {
            return new Set(
                Array.from(reachable).filter(function (identifier) {
                    return !exportGraph.nodes.has(identifier);
                })
            );
        }
    };
}

function requestedExportTargets(
    graph: BindingGraph,
    externalSeeds: ExternalSeeds
): ExpandNeighbors<string> {
    return function (identifier) {
        return externalSeeds.has(identifier)
            ? [ ...graph.expand(identifier), ...graph.exportGraph.externalTargets(identifier) ]
            : graph.expand(identifier);
    };
}

type BindingTraversal = {
    readonly seeds: ReadonlySet<string>;
    readonly expand: BindingGraph['expand'];
};

function bindingTraversal(
    graph: BindingGraph,
    localSeeds: ReadonlySet<string>,
    externalSeeds: ExternalSeeds | undefined
): BindingTraversal {
    return externalSeeds === undefined
        ? { seeds: localSeeds, expand: graph.expand }
        : {
            seeds: new Set([ ...localSeeds, ...externalSeeds ]),
            expand: requestedExportTargets(graph, externalSeeds)
        };
}

function traverseBindings(
    input: ClassifiedReachabilityInput,
    graph: BindingGraph,
    externalSeeds: ExternalSeeds | undefined
): ReadonlySet<string> {
    const localSeeds = gatherLocalSeeds({
        files: input.files,
        entryPointFilePaths: input.entryPointFilePaths,
        declarationIndex: graph.declarationIndex,
        bundleName: input.bundleName,
        trace: input.trace
    }, graph.exportGraph);
    const { seeds, expand } = bindingTraversal(graph, localSeeds, externalSeeds);
    const pass = input.trace?.retention?.beginPass(input.bundleName, seeds);
    const closure = breadthFirstClosure(
        [ ...seeds, ...graph.exportGraph.roots() ],
        expand,
        undefined,
        input.trace === undefined
            ? undefined
            : createReachabilityTrace(
                { bundleName: input.bundleName, trace: input.trace, pass },
                graph.exportGraph,
                seeds
            )
    );
    pass?.complete();
    return closure;
}

type ConservativeReachability = { readonly graph: BindingGraph; readonly closure: ReadonlySet<string>; };

function refineReachability(
    input: ClassifiedReachabilityInput,
    conservative: ConservativeReachability,
    externalSeeds: ExternalSeeds | undefined
): ReachabilityResult {
    const observed = externalSeeds === undefined
        ? conservative.closure
        : breadthFirstClosure(
            externalSeeds,
            requestedExportTargets(conservative.graph, externalSeeds),
            conservative.closure,
            undefined
        );
    const graph = createBindingGraph(input, observed);
    const closure = traverseBindings(input, graph, externalSeeds);
    return {
        bindings: graph.bindingTargets(closure),
        exports: new Map([
            ...graph.exportGraph.survivingExports(closure),
            ...survivingDeclarationExports(input.files, closure)
        ])
    };
}

export function buildReachabilityIndex(
    input: ReachabilityInput
): ReachabilityIndex {
    const files = bindArtifactModuleReferences({ bundleName: input.bundleName, files: input.files });
    const classifiedInput = { ...input, files: classifyFileBindings(files, input.classifySideEffects) };
    const graph = createBindingGraph(classifiedInput, undefined);
    const conservative = {
        graph,
        closure: traverseBindings({ ...classifiedInput, trace: undefined }, graph, undefined)
    };
    const local = refineReachability(classifiedInput, conservative, undefined);
    const resolve = function (externalSeeds: ExternalSeeds | undefined): ReachabilityResult {
        return externalSeeds === undefined
            ? local
            : refineReachability(classifiedInput, conservative, externalSeeds);
    };
    return {
        localReachable: local.bindings,
        resolveWith: resolve
    };
}
