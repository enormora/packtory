import { createWorklist } from '../common/worklist.ts';
import type { GraphNode, GraphNodeIdentifier } from './graph.ts';

type IndexedGraphEntry<TIdentifier, TTarget, TEntry> = {
    readonly identifier: TIdentifier;
    readonly target: TTarget;
    readonly entry: TEntry;
    readonly dependencies: ReadonlySet<TTarget>;
};

type ProjectNode<TIdentifier, TTarget, TEntry, TData> = (
    entry: TEntry,
    identifierForTarget: (target: TTarget) => TIdentifier | undefined
) => TData;

export type BoundNode<TIdentifier extends GraphNodeIdentifier, TData> = {
    readonly view: GraphNode<TIdentifier, TData>;
    readonly adjacentNodes: ReadonlySet<BoundNode<TIdentifier, TData>>;
};

export type ConnectableNode<TIdentifier extends GraphNodeIdentifier, TData> = BoundNode<TIdentifier, TData> & {
    readonly acceptIncomingEdge: () => void;
    readonly connect: (node: ConnectableNode<TIdentifier, TData>) => void;
};

export function createBoundNode<TIdentifier extends GraphNodeIdentifier, TData>(
    identifier: TIdentifier,
    data: TData
): ConnectableNode<TIdentifier, TData> {
    const adjacentNodes = new Set<BoundNode<TIdentifier, TData>>();
    const adjacentNodeIdentifiers = new Set<TIdentifier>();
    let incomingEdges = 0;
    return {
        adjacentNodes,
        view: {
            identifier,
            data,
            adjacentNodeIdentifiers,
            get incomingEdges() {
                return incomingEdges;
            }
        },
        acceptIncomingEdge() {
            incomingEdges += 1;
        },
        connect(node) {
            adjacentNodes.add(node);
            adjacentNodeIdentifiers.add(node.view.identifier);
            node.acceptIncomingEdge();
        }
    };
}

export type IndexedGraphTraversal<TIdentifier extends GraphNodeIdentifier, TData> = {
    readonly traverse: (visitor: (node: GraphNode<TIdentifier, TData>) => void) => void;
};

export function visitReachableNodes<TNode extends { readonly adjacentNodes: ReadonlySet<TNode>; }, TResult>(
    start: TNode,
    visit: (node: TNode) => TResult,
    queued: Readonly<Pick<Set<TNode>, 'add' | 'has'>>
): TResult {
    const pending = createWorklist<TNode>([]);
    function enqueue(neighbor: TNode): void {
        if (!queued.has(neighbor)) {
            queued.add(neighbor);
            pending.schedule(neighbor);
        }
    }

    queued.add(start);
    const result = visit(start);
    start.adjacentNodes.forEach(enqueue);
    for (const next of pending) {
        visit(next);
        next.adjacentNodes.forEach(enqueue);
    }
    return result;
}

type NodeIndex<TIdentifier, TNode> = {
    readonly register: (identifier: TIdentifier, node: TNode) => void;
    readonly find: (identifier: TIdentifier) => TNode | undefined;
    readonly require: (identifier: TIdentifier) => TNode;
    readonly values: () => MapIterator<TNode>;
};

export function createNodeIndex<
    TIdentifier extends GraphNodeIdentifier,
    TNode extends Readonly<Record<string, unknown>>
>(): NodeIndex<TIdentifier, TNode> {
    const nodes = new Map<TIdentifier, TNode>();
    return {
        register(identifier, node) {
            if (nodes.has(identifier)) {
                throw new Error(`Node with id "${identifier}" already exists`);
            }
            nodes.set(identifier, node);
        },
        find: nodes.get.bind(nodes),
        require(identifier) {
            const node = nodes.get(identifier);
            if (node === undefined) {
                throw new Error(`Node with id "${identifier}" does not exist`);
            }
            return node;
        },
        values: nodes.values.bind(nodes)
    };
}

function indexEntries<TIdentifier extends GraphNodeIdentifier, TTarget, TEntry>(
    entries: Iterable<IndexedGraphEntry<TIdentifier, TTarget, TEntry>>
): NodeIndex<TIdentifier, IndexedGraphEntry<TIdentifier, TTarget, TEntry>> {
    const indexed = createNodeIndex<TIdentifier, IndexedGraphEntry<TIdentifier, TTarget, TEntry>>();
    for (const entry of entries) {
        indexed.register(entry.identifier, entry);
    }
    return indexed;
}

type NodeRegistration<TIdentifier extends GraphNodeIdentifier, TTarget, TData> = {
    readonly source: IndexedGraphEntry<TIdentifier, TTarget, unknown>;
    readonly node: ConnectableNode<TIdentifier, TData>;
};

function connectNodes<TIdentifier extends GraphNodeIdentifier, TTarget, TData>(
    registrations: readonly NodeRegistration<TIdentifier, TTarget, TData>[]
): void {
    const owners = new Map(
        registrations.values().map(function ({ source, node }) {
            return [ source.target, node ] as const;
        })
    );
    for (const { source, node } of registrations) {
        for (const dependency of source.dependencies) {
            const owner = owners.get(dependency);
            if (owner !== undefined) {
                node.connect(owner);
            }
        }
    }
}

export function visitRoots<TIdentifier extends GraphNodeIdentifier, TData>(
    nodes: Iterable<BoundNode<TIdentifier, TData>>,
    visit: (node: BoundNode<TIdentifier, TData>) => void
): void {
    const queued = new Set<BoundNode<TIdentifier, TData>>();
    for (const node of nodes) {
        if (node.view.incomingEdges === 0) {
            visitReachableNodes(node, visit, queued);
        }
    }
}

function traversalFor<TIdentifier extends GraphNodeIdentifier, TData>(
    nodes: Iterable<BoundNode<TIdentifier, TData>>
): IndexedGraphTraversal<TIdentifier, TData> {
    return {
        traverse(visitor) {
            visitRoots(nodes, function (node) {
                visitor(node.view);
            });
        }
    };
}

export function createIndexedGraphTraversal<TIdentifier extends GraphNodeIdentifier, TTarget, TEntry, TData>(
    entries: Iterable<IndexedGraphEntry<TIdentifier, TTarget, TEntry>>,
    projectNode: ProjectNode<TIdentifier, TTarget, TEntry, TData>
): IndexedGraphTraversal<TIdentifier, TData> {
    const indexed = indexEntries(entries);
    const identifiers = new Map(
        indexed.values().map(function ({ target, identifier }) {
            return [ target, identifier ] as const;
        })
    );
    const identifierForTarget = identifiers.get.bind(identifiers);
    const registrations = Array.from(indexed.values(), function (source) {
        return { source, node: createBoundNode(source.identifier, projectNode(source.entry, identifierForTarget)) };
    });
    connectNodes(registrations);
    return traversalFor(registrations.map(function ({ node }) {
        return node;
    }));
}
