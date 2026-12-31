import { createWorklist } from '../common/worklist.ts';

type ChainRules<Item, Identity> = {
    readonly identityOf: (item: Item) => Identity;
    readonly successorOf: (item: Item) => Item | undefined;
};

export function* followChain<Item, Identity>(
    first: Item | undefined,
    rules: ChainRules<Item, Identity>
): Iterable<Item> {
    const visited = new Set<Identity>();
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
