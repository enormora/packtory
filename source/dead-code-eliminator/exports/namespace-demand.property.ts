import assert from 'node:assert';
import {
    array,
    assert as assertProperty,
    constant,
    constantFrom,
    letrec,
    oneof,
    property as defineProperty,
    tuple
} from 'fast-check';
import { suite, test } from 'mocha';
import { allNamespaceProperties, mergeNamespaceDemand, type NamespaceDemand } from './namespace-demand.ts';

function expectedJoin(left: NamespaceDemand, right: NamespaceDemand): NamespaceDemand {
    if (left === allNamespaceProperties || right === allNamespaceProperties) {
        return allNamespaceProperties;
    }
    const result = new Map(left);
    for (const [ name, demand ] of right) {
        const previous = result.get(name);
        result.set(name, previous === undefined ? demand : expectedJoin(previous, demand));
    }
    return result;
}

const demands = letrec<{ readonly demand: NamespaceDemand; }>(function (tie) {
    const propertyDemands = array(tuple(constantFrom('first', 'second', 'third'), tie('demand')), {
        maxLength: 4
    })
        .map(function (entries) {
            return new Map(entries);
        });
    return {
        demand: oneof(
            { maxDepth: 4 },
            constant<NamespaceDemand>(allNamespaceProperties),
            propertyDemands
        )
    };
})
    .demand;

suite('namespace demand properties', function () {
    test('matches finite-tree joins and reuses fixed points', async function () {
        await assertProperty(
            defineProperty(demands, demands, function (firstConsumer, secondConsumer) {
                const actual = mergeNamespaceDemand(firstConsumer, secondConsumer);
                assert.deepStrictEqual(actual, expectedJoin(firstConsumer, secondConsumer));
                assert.deepStrictEqual(actual, mergeNamespaceDemand(secondConsumer, firstConsumer));
                assert.strictEqual(mergeNamespaceDemand(actual, secondConsumer), actual);
            }),
            { numRuns: 500 }
        );
    });
});
