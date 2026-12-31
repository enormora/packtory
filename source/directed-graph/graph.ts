import { map } from 'remeda';
import { Result } from 'true-myth';
import { isNonEmpty } from '../common/non-empty.ts';

export type GraphNodeIdentifier = number | string;
type NonEmptyGeneration<T> = readonly [T, ...(readonly T[])];
export type DependencyGenerations<T> = readonly NonEmptyGeneration<T>[];
export type NonEmptyDependencyGenerations<T> = NonEmptyGeneration<NonEmptyGeneration<T>>;

export function mapDependencyGenerations<TEntry, TResult>(
    generations: NonEmptyDependencyGenerations<TEntry>,
    transform: (entry: TEntry) => TResult
): NonEmptyDependencyGenerations<TResult>;
export function mapDependencyGenerations<TEntry, TResult>(
    generations: DependencyGenerations<TEntry>,
    transform: (entry: TEntry) => TResult
): DependencyGenerations<TResult>;
export function mapDependencyGenerations<TEntry, TResult>(
    generations: DependencyGenerations<TEntry>,
    transform: (entry: TEntry) => TResult
): DependencyGenerations<TResult> {
    return map(generations, function (generation) {
        return map(generation, transform);
    });
}

type DependencyTopologyIssues = readonly [string, ...(readonly string[])];

export type GraphNode<TIdentifier extends GraphNodeIdentifier, TData> = {
    readonly identifier: TIdentifier;
    readonly data: TData;
    readonly adjacentNodeIdentifiers: ReadonlySet<TIdentifier>;
};
type PrerequisitesFor<TNode> = (node: TNode) => readonly TNode[];

type CyclePath<TNode> = readonly [...TNode[], TNode, TNode];

function cyclePathsFrom<TNode>(
    node: TNode,
    path: readonly TNode[],
    prerequisitesFor: PrerequisitesFor<TNode>
): readonly CyclePath<TNode>[] {
    const nextPath = [ ...path, node ] as const;
    const ancestors = new Set(nextPath);
    return prerequisitesFor(node).flatMap(function (dependency): readonly CyclePath<TNode>[] {
        return ancestors.has(dependency)
            ? [ [ ...nextPath, dependency ] ]
            : cyclePathsFrom(dependency, nextPath, prerequisitesFor);
    });
}

function detectGraphCycles<TNode>(
    nodes: Iterable<TNode>,
    prerequisitesFor: PrerequisitesFor<TNode>
): readonly CyclePath<TNode>[] {
    const cycles: CyclePath<TNode>[] = [];
    const nodesWithinCycles = new Set<TNode>();
    const unvisited = Iterator.from(nodes).filter(function (node) {
        return !nodesWithinCycles.has(node);
    });
    for (const node of unvisited) {
        const paths = cyclePathsFrom(node, [], prerequisitesFor);
        cycles.push(...paths);
        for (const member of paths.flat()) {
            nodesWithinCycles.add(member);
        }
    }
    return cycles;
}

type TopologyCandidate<TNode> = {
    readonly node: TNode;
    readonly registrationOrder: number;
    readonly prerequisites: readonly TopologyCandidate<TNode>[];
    readonly consumers: readonly TopologyCandidate<TNode>[];
    readonly bindPrerequisites: (candidateFor: (node: TNode) => TopologyCandidate<TNode>) => void;
    readonly recordConsumer: (consumer: TopologyCandidate<TNode>) => void;
    readonly isReady: () => boolean;
    readonly completePrerequisite: () => boolean;
};

function createTopologyCandidate<TNode>(
    node: TNode,
    registrationOrder: number,
    prerequisiteNodes: readonly TNode[]
): TopologyCandidate<TNode> {
    const consumers: TopologyCandidate<TNode>[] = [];
    const prerequisites: TopologyCandidate<TNode>[] = [];
    let remaining = prerequisiteNodes.length;
    const candidate: TopologyCandidate<TNode> = {
        node,
        registrationOrder,
        prerequisites,
        consumers,
        bindPrerequisites(candidateFor) {
            for (const prerequisiteNode of prerequisiteNodes) {
                const prerequisite = candidateFor(prerequisiteNode);
                prerequisites.push(prerequisite);
                prerequisite.recordConsumer(candidate);
            }
        },
        recordConsumer(consumer) {
            consumers.push(consumer);
        },
        isReady() {
            return remaining === 0;
        },
        completePrerequisite() {
            remaining -= 1;
            return remaining === 0;
        }
    };
    return candidate;
}

type TopologyCandidates<TNode> = {
    readonly candidates: readonly TopologyCandidate<TNode>[];
    readonly initial: ReadonlySet<TopologyCandidate<TNode>>;
};

function topologyCandidates<TNode>(
    nodes: readonly TNode[],
    prerequisitesFor: PrerequisitesFor<TNode>
): TopologyCandidates<TNode> {
    const candidates = new Map<TNode, TopologyCandidate<TNode>>();
    function candidateFor(node: TNode): TopologyCandidate<TNode> {
        const known = candidates.get(node);
        if (known !== undefined) {
            return known;
        }
        const candidate = createTopologyCandidate(node, candidates.size, prerequisitesFor(node));
        candidates.set(node, candidate);
        return candidate;
    }

    const initial = new Set(nodes.values().map(candidateFor));
    candidates.forEach(function (consumer) {
        consumer.bindPrerequisites(candidateFor);
    });
    return { candidates: Array.from(candidates.values()), initial };
}

function nextTopologicalGeneration<TNode>(
    generation: NonEmptyGeneration<TopologyCandidate<TNode>>
): readonly TopologyCandidate<TNode>[] {
    const ready = new Set<TopologyCandidate<TNode>>();
    for (const { consumers } of generation) {
        for (const consumer of consumers) {
            if (consumer.completePrerequisite()) {
                ready.add(consumer);
            }
        }
    }
    return Array.from(ready).toSorted(function (left, right) {
        return left.registrationOrder - right.registrationOrder;
    });
}

type TopologicalLayers<TNode> = {
    readonly generations: DependencyGenerations<TNode>;
    readonly unscheduled: ReadonlySet<TopologyCandidate<TNode>>;
};

function collectTopologicalLayers<TNode>(
    candidates: readonly TopologyCandidate<TNode>[]
): TopologicalLayers<TNode> {
    const unscheduled = new Set(candidates);
    let generation: readonly TopologyCandidate<TNode>[] = candidates.filter(function (candidate) {
        return candidate.isReady();
    });
    const generations = candidates.reduce<NonEmptyGeneration<TNode>[]>(function (layers) {
        if (!isNonEmpty(generation)) {
            return layers;
        }

        layers.push(map(generation, function (candidate) {
            unscheduled.delete(candidate);
            return candidate.node;
        }));
        generation = nextTopologicalGeneration(generation);
        return layers;
    }, []);
    return { generations, unscheduled };
}

export function dependencyTopologyOf<TNode>(
    nodes: NonEmptyGeneration<TNode>,
    prerequisitesFor: PrerequisitesFor<TNode>,
    nameOf: (node: TNode) => string
): Result<NonEmptyDependencyGenerations<TNode>, DependencyTopologyIssues>;
export function dependencyTopologyOf<TNode>(
    nodes: readonly TNode[],
    prerequisitesFor: PrerequisitesFor<TNode>,
    nameOf: (node: TNode) => string
): Result<DependencyGenerations<TNode>, DependencyTopologyIssues>;
export function dependencyTopologyOf<TNode>(
    nodes: readonly TNode[],
    prerequisitesFor: PrerequisitesFor<TNode>,
    nameOf: (node: TNode) => string
): Result<DependencyGenerations<TNode>, DependencyTopologyIssues> {
    const { candidates, initial } = topologyCandidates(nodes, prerequisitesFor);
    const { generations, unscheduled } = collectTopologicalLayers(candidates);
    const cycles = detectGraphCycles(initial.intersection(unscheduled), function ({ prerequisites }) {
        return prerequisites;
    });
    if (isNonEmpty(cycles)) {
        return Result.err(map(cycles, function (cycle) {
            const names = cycle.map(function ({ node }) {
                return nameOf(node);
            });
            return `Unexpected cyclic dependency path: [${names.join('→')}]`;
        }));
    }
    return Result.ok(generations);
}
