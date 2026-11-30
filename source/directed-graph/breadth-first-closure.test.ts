import assert from 'node:assert';
import { suite, test } from 'mocha';
import { breadthFirstClosure, type ExpandNeighbors } from './breadth-first-closure.ts';

function runBreadthFirst(
    seeds: readonly string[],
    expand: ExpandNeighbors<string>,
    initialVisited: ReadonlySet<string> | undefined
): Set<string> {
    return breadthFirstClosure(seeds, expand, initialVisited, undefined);
}

function fromGraph(graph: Readonly<Record<string, readonly string[]>>): (identifier: string) => readonly string[] {
    return function (identifier) {
        return graph[identifier] ?? [];
    };
}

function noNeighbors(): readonly [] {
    return [];
}

suite('bfs-closure', function () {
    test('breadthFirstClosure returns just the seeds when the expand function yields no neighbors', function () {
        assert.deepStrictEqual(runBreadthFirst([ 'a', 'b' ], noNeighbors, undefined), new Set([ 'a', 'b' ]));
    });

    test('breadthFirstClosure returns the initial visited set when no seeds are provided', function () {
        assert.deepStrictEqual(runBreadthFirst([], noNeighbors, new Set([ 'pre-a' ])), new Set([ 'pre-a' ]));
    });

    test('breadthFirstClosure accepts an empty seed list without expanding', function () {
        const expanded: string[] = [];

        assert.deepStrictEqual(
            runBreadthFirst([], function (identifier) {
                expanded.push(identifier);
                return [];
            }, undefined),
            new Set<string>()
        );
        assert.deepStrictEqual(expanded, []);
    });

    test('breadthFirstClosure expands transitively through neighbors yielded by expand', function () {
        assert.deepStrictEqual(
            runBreadthFirst([ 'a' ], fromGraph({ a: [ 'b' ], b: [ 'c' ], c: [] }), undefined),
            new Set([ 'a', 'b', 'c' ])
        );
    });

    test('breadthFirstClosure does not expand previously visited neighbors', function () {
        const expanded: string[] = [];

        const result = runBreadthFirst(
            [ 'a' ],
            function (identifier) {
                expanded.push(identifier);
                return identifier === 'a' ? [ 'b' ] : [];
            },
            new Set([ 'b' ])
        );

        assert.deepStrictEqual(result, new Set([ 'a', 'b' ]));
        assert.deepStrictEqual(expanded, [ 'a' ]);
    });

    test('breadthFirstClosure terminates on cycles without revisiting visited nodes', function () {
        assert.deepStrictEqual(
            runBreadthFirst([ 'a' ], fromGraph({ a: [ 'b' ], b: [ 'a', 'c' ], c: [] }), undefined),
            new Set([ 'a', 'b', 'c' ])
        );
    });

    suite('allocation and traversal contracts', function () {
        test('breadthFirstClosure traverses wide graphs with deep branches in breadth-first order', function () {
            const branches = Array.from({ length: 10_000 }, function (_value, index) {
                return `branch-${index}`;
            });
            const expanded: string[] = [];
            const result = runBreadthFirst(
                [ 'root' ],
                function (identifier) {
                    expanded.push(identifier);
                    if (identifier === 'root') {
                        return branches;
                    }
                    return identifier.startsWith('branch-') ? [ `leaf-${identifier}` ] : [];
                },
                undefined
            );

            const expected = [
                'root',
                ...branches,
                ...branches.map(function (identifier) {
                    return `leaf-${identifier}`;
                })
            ];
            assert.deepStrictEqual(expanded, expected);
            assert.deepStrictEqual(result, new Set(expected));
        });

        test('breadthFirstClosure preserves seed order and reports each newly discovered neighbor once', function () {
            const expanded: string[] = [];
            const added: (readonly string[])[] = [];
            const initialVisited = new Set([ 'previous', 'a' ]);
            const result = breadthFirstClosure(
                [ 'a', 'b', 'a' ],
                function (identifier) {
                    expanded.push(identifier);
                    return fromGraph({ a: [ 'c', 'previous', 'c' ], b: [ 'c', 'd' ], c: [ 'a' ] })(identifier);
                },
                initialVisited,
                function (current, neighbor) {
                    added.push([ current, neighbor ]);
                }
            );

            assert.deepStrictEqual(expanded, [ 'a', 'b', 'c', 'd' ]);
            assert.deepStrictEqual(added, [ [ 'a', 'c' ], [ 'b', 'd' ] ]);
            assert.deepStrictEqual(Array.from(result), [ 'previous', 'a', 'b', 'c', 'd' ]);
            assert.deepStrictEqual(initialVisited, new Set([ 'previous', 'a' ]));
            result.add('later');
            assert.deepStrictEqual(initialVisited, new Set([ 'previous', 'a' ]));
        });
    });
});
