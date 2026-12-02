export type Worklist<T> = Iterable<T> & {
    readonly schedule: (item: T) => void;
    readonly scheduleAll: (items: Iterable<T>) => void;
};

export function createWorklist<T>(initialItems: Iterable<T>): Worklist<T> {
    let items = Array.from(initialItems);
    let pending = items.values();

    function* consume(): IterableIterator<T> {
        for (let next = pending.next(); next.done !== true; next = pending.next()) {
            yield next.value;
        }
        items = [];
        pending = items.values();
    }

    return {
        [Symbol.iterator]: consume,
        schedule(item) {
            items.push(item);
        },
        scheduleAll(additions) {
            for (const item of additions) {
                items.push(item);
            }
        }
    };
}
