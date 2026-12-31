import { createWorklist } from '../common/worklist.ts';

type ChainRules<Item> = {
    readonly identityOf: (item: Item) => unknown;
    readonly successorOf: (item: Item) => Item | undefined;
};

export function* followChain<Item>(first: Item | undefined, rules: ChainRules<Item>): Iterable<Item> {
    const visited = new Set<unknown>();
    function unvisited(item: Item | undefined): readonly Item[] {
        return item === undefined || visited.has(rules.identityOf(item)) ? [] : [ item ];
    }
    const pending = createWorklist(unvisited(first));
    for (const item of pending) {
        visited.add(rules.identityOf(item));
        yield item;
        pending.scheduleAll(unvisited(rules.successorOf(item)));
    }
}
