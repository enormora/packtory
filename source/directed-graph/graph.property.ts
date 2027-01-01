import assert from 'node:assert';
import {
    type Arbitrary,
    assert as assertProperty,
    integer,
    property as defineProperty,
    shuffledSubarray
} from 'fast-check';
import { suite, test } from 'mocha';
import { scheduleGraph, type GraphSchedule } from '../test-libraries/graph-test-support.ts';

type GraphEdge = { readonly from: string; readonly to: string; };
type GraphShape = {
    readonly nodeIdentifiers: readonly string[];
    readonly edges: readonly GraphEdge[];
};
function nodeIdentifierAt(nodeIdentifiers: readonly string[], index: number): string {
    const nodeIdentifier = nodeIdentifiers[index];
    if (nodeIdentifier === undefined) {
        throw new Error(`Missing generated node id at index ${index}`);
    }
    return nodeIdentifier;
}
function positionOf(positions: ReadonlyMap<string, number>, nodeIdentifier: string): number {
    const position = positions.get(nodeIdentifier);
    if (position === undefined) {
        throw new Error(`Missing generated node position for "${nodeIdentifier}"`);
    }
    return position;
}
function topologyOf(shape: GraphShape): GraphSchedule {
    return scheduleGraph(Object.fromEntries(shape.nodeIdentifiers.map(function (name) {
        const dependencies = shape
            .edges
            .filter(function ({ from }) {
                return from === name;
            })
            .map(function ({ to }) {
                return to;
            });
        return [ name, dependencies ];
    })));
}

function createDirectedAcyclicGraphArbitrary(): Arbitrary<GraphShape> {
    return integer({
        min: 1,
        max: 4
    })
        .chain(function (nodeCount) {
            const nodeIdentifiers = Array.from({
                length: nodeCount
            }, function (_unused, index) {
                return `node-${index}`;
            });
            const nodeIndexes = Array.from(nodeIdentifiers.keys());
            const possibleEdges = nodeIndexes.flatMap(function (fromIndex) {
                return nodeIndexes.flatMap(function (toIndex) {
                    if (fromIndex < toIndex && toIndex !== fromIndex + 1) {
                        return [ [ fromIndex, toIndex ] as const ];
                    }
                    return [];
                });
            });
            return shuffledSubarray(possibleEdges).map(function (edges) {
                const graphShape: GraphShape = {
                    nodeIdentifiers,
                    edges: edges.map(function ([ fromIndex, toIndex ]) {
                        return {
                            from: nodeIdentifierAt(nodeIdentifiers, fromIndex),
                            to: nodeIdentifierAt(nodeIdentifiers, toIndex)
                        };
                    })
                };
                return graphShape;
            });
        });
}
function createCyclicGraphArbitrary(): Arbitrary<GraphShape> {
    return integer({
        min: 2,
        max: 4
    })
        .map(function (nodeCount) {
            const nodeIdentifiers = Array.from({
                length: nodeCount
            }, function (_unused, index) {
                return `cycle-${index}`;
            });
            const graphShape: GraphShape = {
                nodeIdentifiers,
                edges: nodeIdentifiers.map(function (nodeIdentifier, index) {
                    return {
                        from: nodeIdentifier,
                        to: nodeIdentifierAt(nodeIdentifiers, (index + 1) % nodeIdentifiers.length)
                    };
                })
            };
            return graphShape;
        });
}

suite('dependency graph topology', function () {
    test('schedules every declared node exactly once after all of its prerequisites', async function () {
        await assertProperty(
            defineProperty(createDirectedAcyclicGraphArbitrary(), function (shape) {
                const result = topologyOf(shape);
                assert.ok(result.isOk);
                const positions = new Map<string, number>();
                for (const [ index, generation ] of result.value.entries()) {
                    for (const identifier of generation) {
                        positions.set(identifier, index);
                    }
                }
                assert.strictEqual(result.value.flat().length, shape.nodeIdentifiers.length);
                assert.deepStrictEqual(new Set(positions.keys()), new Set(shape.nodeIdentifiers));
                for (const { from, to } of shape.edges) {
                    assert.ok(positionOf(positions, to) < positionOf(positions, from));
                }
            })
        );
    });

    test('reports every generated cycle with its closing node', async function () {
        await assertProperty(
            defineProperty(createCyclicGraphArbitrary(), function (shape) {
                const result = topologyOf(shape);
                assert.ok(result.isErr);
                const [ first ] = shape.nodeIdentifiers;
                assert.deepStrictEqual(result.error, [
                    `Unexpected cyclic dependency path: [${[ ...shape.nodeIdentifiers, first ].join('→')}]`
                ]);
            })
        );
    });
});
