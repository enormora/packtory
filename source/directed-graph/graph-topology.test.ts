import assert from 'node:assert';
import { suite, test } from 'mocha';
import { scheduleGraph } from '../test-libraries/graph-test-support.ts';
import { dependencyTopologyOf } from './graph.ts';

suite('dependency graph topology', function () {
    test('waits for all prerequisites and orders each generation by registration', function () {
        const result = scheduleGraph({
            app: [ 'leaf', 'middle' ],
            middle: [ 'leaf' ],
            separate: [ 'leaf' ],
            leaf: []
        });

        assert.ok(result.isOk);
        assert.deepStrictEqual(result.value, [ [ 'leaf' ], [ 'middle', 'separate' ], [ 'app' ] ]);
    });

    test('uses registration order when newly ready consumers share a generation', function () {
        const result = scheduleGraph({
            first: [ 'second-root' ],
            second: [ 'first-root' ],
            'first-root': [],
            'second-root': []
        });

        assert.ok(result.isOk);
        assert.deepStrictEqual(result.value, [ [ 'first-root', 'second-root' ], [ 'first', 'second' ] ]);
    });

    test('reports cycles using the prerequisite edges it already bound', function () {
        const graph = { first: [ 'second' ], second: [ 'first' ] } as const;
        const requested: string[] = [];
        const topology = dependencyTopologyOf<keyof typeof graph>(
            [ 'first' ],
            function (node) {
                requested.push(node);
                return graph[node];
            },
            function (node) {
                return node;
            }
        );

        assert.ok(topology.isErr);
        assert.deepStrictEqual(topology.error, [ 'Unexpected cyclic dependency path: [first→second→first]' ]);
        assert.deepStrictEqual(requested, [ 'first', 'second' ]);
    });

    test('reports cycle paths even after scheduling independent packages', function () {
        const result = scheduleGraph({
            independent: [],
            prefix: [ 'first' ],
            first: [ 'independent', 'second' ],
            second: [ 'first' ],
            separate: [ 'separate' ]
        });

        assert.ok(result.isErr);
        assert.deepStrictEqual(result.error, [
            'Unexpected cyclic dependency path: [prefix→first→second→first]',
            'Unexpected cyclic dependency path: [separate→separate]'
        ]);
    });
});
