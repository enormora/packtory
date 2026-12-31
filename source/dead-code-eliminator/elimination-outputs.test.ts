import assert from 'node:assert';
import { suite, test } from 'mocha';
import { analyzedBundle } from '../test-libraries/bundle-fixtures.ts';
import { bundleForCodeFile, inputForBundle } from '../test-libraries/eliminator-test-support.ts';
import { attachEliminationOutputs, collectEliminationOutputs } from './elimination-outputs.ts';

const input = inputForBundle(bundleForCodeFile({
    name: 'reused-package',
    inputFilePath: '/workspace/index.js',
    targetFilePath: 'index.js',
    content: 'export const original = 0;'
}));

suite('elimination outputs', function () {
    test('reattaches a restored bundle to the current scheduled input', function () {
        const currentInput = { ...input, requestedBy: 'current schedule' };
        const bundle = analyzedBundle({ ...input.bundle, contents: [], sideEffectsField: false });

        assert.deepStrictEqual(
            attachEliminationOutputs([ [ currentInput ] ], [ [ bundle ] ]),
            [ [ { input: currentInput, bundle } ] ]
        );
    });

    test('collects output bundles in generation order', function () {
        const first = analyzedBundle({ name: 'dependency' });
        const second = analyzedBundle({ name: 'consumer' });

        assert.deepStrictEqual(
            collectEliminationOutputs([ [ { input, bundle: first } ], [ { input, bundle: second } ] ]),
            [ [ first ], [ second ] ]
        );
    });
});
