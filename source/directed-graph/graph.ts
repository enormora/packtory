import { hasAtLeast, map } from 'remeda';
import { Result } from 'true-myth';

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

function cyclePathsFrom<TNode>(
    node: TNode,
    path: readonly TNode[],
    prerequisitesFor: PrerequisitesFor<TNode>
): readonly (readonly TNode[])[] {
    const nextPath = [ ...path, node ];
    const ancestors = new Set(nextPath);
    return prerequisitesFor(node).flatMap(function (dependency) {
        return ancestors.has(dependency)
            ? [ [ ...nextPath, dependency ] ]
            : cyclePathsFrom(dependency, nextPath, prerequisitesFor);
    });
}

function detectGraphCycles<TNode>(
    nodes: Iterable<TNode>,
    prerequisitesFor: PrerequisitesFor<TNode>
): readonly (readonly TNode[])[] {
    const cycles: (readonly TNode[])[] = [];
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
    readonly prerequisites: readonly TNode[];
    readonly consumers: readonly TopologyCandidate<TNode>[];
    readonly recordConsumer: (consumer: TopologyCandidate<TNode>) => void;
    readonly isReady: () => boolean;
    readonly completePrerequisite: () => boolean;
};

function createTopologyCandidate<TNode>(
    node: TNode,
    registrationOrder: number,
    prerequisites: readonly TNode[]
): TopologyCandidate<TNode> {
    const consumers: TopologyCandidate<TNode>[] = [];
    let remaining = prerequisites.length;
    return {
        node,
        registrationOrder,
        prerequisites,
        consumers,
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
}

function topologyCandidates<TNode>(
    nodes: readonly TNode[],
    prerequisitesFor: PrerequisitesFor<TNode>
): readonly TopologyCandidate<TNode>[] {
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

    for (const node of nodes) {
        candidateFor(node);
    }
    candidates.forEach(function (consumer) {
        for (const prerequisite of consumer.prerequisites) {
            candidateFor(prerequisite).recordConsumer(consumer);
        }
    });
    return Array.from(candidates.values());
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
    readonly unscheduledNodes: ReadonlySet<TNode>;
};

function collectTopologicalLayers<TNode>(
    candidates: readonly TopologyCandidate<TNode>[]
): TopologicalLayers<TNode> {
    const unscheduled = new Set(candidates);
    let generation: readonly TopologyCandidate<TNode>[] = candidates.filter(function (candidate) {
        return candidate.isReady();
    });
    const generations = candidates.reduce<NonEmptyGeneration<TNode>[]>(function (layers) {
        if (!hasAtLeast(generation, 1)) {
            return layers;
        }

        layers.push(map(generation, function (candidate) {
            unscheduled.delete(candidate);
            return candidate.node;
        }));
        generation = nextTopologicalGeneration(generation);
        return layers;
    }, []);
    return {
        generations,
        unscheduledNodes: new Set(
            unscheduled.values().map(function ({ node }) {
                return node;
            })
        )
    };
}

export function dependencyTopologyOf<TNode>(
    nodes: readonly TNode[],
    prerequisitesFor: PrerequisitesFor<TNode>,
    nameOf: (node: TNode) => string
): Result<DependencyGenerations<TNode>, DependencyTopologyIssues> {
    const layers = collectTopologicalLayers(topologyCandidates(nodes, prerequisitesFor));
    const cycles = detectGraphCycles(
        nodes.filter(function (node) {
            return layers.unscheduledNodes.has(node);
        }),
        prerequisitesFor
    );
    if (hasAtLeast(cycles, 1)) {
        return Result.err(map(cycles, function (cycle) {
            return `Unexpected cyclic dependency path: [${cycle.map(nameOf).join('→')}]`;
        }));
    }
    return Result.ok(layers.generations);
}
