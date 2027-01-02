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
    readonly openPrerequisites: ReadonlySet<TopologyCandidate<TNode>>;
    readonly consumers: readonly TopologyCandidate<TNode>[];
    readonly bindPrerequisites: (candidateFor: (node: TNode) => TopologyCandidate<TNode>) => void;
    readonly recordConsumer: (consumer: TopologyCandidate<TNode>) => void;
    readonly isReady: () => boolean;
    readonly completePrerequisite: (prerequisite: TopologyCandidate<TNode>) => boolean;
};

function createTopologyCandidate<TNode>(
    node: TNode,
    registrationOrder: number,
    prerequisiteNodes: readonly TNode[]
): TopologyCandidate<TNode> {
    const consumers: TopologyCandidate<TNode>[] = [];
    const openPrerequisites = new Set<TopologyCandidate<TNode>>();
    const candidate: TopologyCandidate<TNode> = {
        node,
        registrationOrder,
        openPrerequisites,
        consumers,
        bindPrerequisites(candidateFor) {
            for (const prerequisiteNode of prerequisiteNodes) {
                const prerequisite = candidateFor(prerequisiteNode);
                openPrerequisites.add(prerequisite);
                prerequisite.recordConsumer(candidate);
            }
        },
        recordConsumer(consumer) {
            consumers.push(consumer);
        },
        isReady() {
            return openPrerequisites.size === 0;
        },
        completePrerequisite(prerequisite) {
            openPrerequisites.delete(prerequisite);
            return openPrerequisites.size === 0;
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
    for (const prerequisite of generation) {
        for (const consumer of prerequisite.consumers) {
            if (consumer.completePrerequisite(prerequisite)) {
                ready.add(consumer);
            }
        }
    }
    return Array.from(ready).toSorted(function (left, right) {
        return left.registrationOrder - right.registrationOrder;
    });
}

function collectTopologicalLayers<TNode>(
    candidates: readonly TopologyCandidate<TNode>[]
): DependencyGenerations<TNode> {
    let generation: readonly TopologyCandidate<TNode>[] = candidates.filter(function (candidate) {
        return candidate.isReady();
    });
    return candidates.reduce<NonEmptyGeneration<TNode>[]>(function (layers) {
        if (!hasAtLeast(generation, 1)) {
            return layers;
        }

        layers.push(map(generation, function (candidate) {
            return candidate.node;
        }));
        generation = nextTopologicalGeneration(generation);
        return layers;
    }, []);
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
    const generations = collectTopologicalLayers(candidates);
    const cycles = detectGraphCycles(initial, function ({ openPrerequisites }) {
        return Array.from(openPrerequisites);
    });
    if (hasAtLeast(cycles, 1)) {
        return Result.err(map(cycles, function (cycle) {
            const names = cycle.map(function ({ node }) {
                return nameOf(node);
            });
            return `Unexpected cyclic dependency path: [${names.join('→')}]`;
        }));
    }
    return Result.ok(generations);
}
