export type ExpandNeighbors<T> = (current: T) => ReadonlySet<T> | readonly T[];
export type NeighborDiscovered<T> = (current: T, neighbor: T) => void;

export function breadthFirstClosure<T>(
    seeds: Iterable<T>,
    expand: ExpandNeighbors<T>,
    initialVisited: ReadonlySet<T> | undefined,
    neighborAdded: NeighborDiscovered<T> | undefined
): Set<T> {
    const pending = new Set(seeds);

    function enqueue(current: T, neighbor: T): void {
        if (initialVisited?.has(neighbor) === true) {
            return;
        }
        if (neighborAdded !== undefined && !pending.has(neighbor)) {
            neighborAdded(current, neighbor);
        }
        pending.add(neighbor);
    }

    for (const current of pending) {
        for (const neighbor of expand(current)) {
            enqueue(current, neighbor);
        }
    }
    return initialVisited?.union(pending) ?? pending;
}
