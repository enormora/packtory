import assert from 'node:assert';
import { suite, test } from 'mocha';
import { runNodeProbe } from '../../source/test-libraries/run-node-probe.ts';

const graphProbeTimeoutMilliseconds = 3000;

suite('graph termination', function () {
    test('dependency topology completes promptly for self-referential graphs', async function () {
        const result = await runNodeProbe(
            `
                import { scheduleGraph } from './source/test-libraries/graph-test-support.ts';

                const schedule = scheduleGraph({ a: ['a'] });
                console.log(JSON.stringify(schedule.error));
            `,
            { timeoutMilliseconds: graphProbeTimeoutMilliseconds }
        );

        assert.deepStrictEqual(result, [ 'Unexpected cyclic dependency path: [a→a]' ]);
    });

    test('breadth-first closure completes promptly for cyclic graphs', async function () {
        const result = await runNodeProbe(
            `
                import { breadthFirstClosure } from './source/directed-graph/breadth-first-closure.ts';

                const edges = new Map([['a', ['b']], ['b', ['a']]]);
                const closure = breadthFirstClosure(['a'], (node) => edges.get(node) ?? [], undefined, undefined);
                console.log(JSON.stringify([...closure]));
            `,
            { timeoutMilliseconds: graphProbeTimeoutMilliseconds }
        );

        assert.deepStrictEqual(result, [ 'a', 'b' ]);
    });

    test('dependency topology completes promptly for acyclic graphs', async function () {
        const result = await runNodeProbe(
            `
                import { scheduleGraph } from './source/test-libraries/graph-test-support.ts';

                const schedule = scheduleGraph({ a: ['b'], b: [] });
                console.log(JSON.stringify(schedule.value));
            `,
            { timeoutMilliseconds: graphProbeTimeoutMilliseconds }
        );

        assert.deepStrictEqual(result, [ [ 'b' ], [ 'a' ] ]);
    });
});
