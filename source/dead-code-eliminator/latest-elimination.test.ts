import assert from 'node:assert';
import { suite, test } from 'mocha';
import { analyzedBundle } from '../test-libraries/bundle-fixtures.ts';
import { bundleForCodeFile, inputForBundle } from '../test-libraries/eliminator-test-support.ts';
import { createLatestElimination } from './latest-elimination.ts';

type RepeatedElimination = {
    readonly eliminate: () => void;
    readonly forget: () => void;
    readonly analyses: () => number;
};

function repeatElimination(): RepeatedElimination {
    const latest = createLatestElimination();
    const input = inputForBundle(bundleForCodeFile({
        name: 'package',
        inputFilePath: '/workspace/index.js',
        targetFilePath: 'index.js',
        content: 'export const value = 1;'
    }));
    let analyses = 0;
    return {
        eliminate() {
            latest.reuseOrAnalyze([ [ input ] ], function () {
                analyses += 1;
                return [ [ { input, bundle: analyzedBundle({ name: 'package' }) } ] ];
            });
        },
        forget: latest.forget,
        analyses() {
            return analyses;
        }
    };
}

suite('latest elimination', function () {
    test('reuses the outputs of an unchanged schedule', function () {
        const elimination = repeatElimination();
        elimination.eliminate();
        elimination.eliminate();

        assert.strictEqual(elimination.analyses(), 1);
    });

    test('analyzes an unchanged schedule again after forgetting the outputs', function () {
        const elimination = repeatElimination();
        elimination.eliminate();
        elimination.forget();
        elimination.eliminate();

        assert.strictEqual(elimination.analyses(), 2);
    });
});
