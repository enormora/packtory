import assert from 'node:assert';
import { suite, test } from 'mocha';
import { constant } from 'remeda';
import { createEvaluationContext } from './initial-evaluation-context.ts';

suite('initial evaluation context', function () {
    test('does not trust package state by default', function () {
        const context = createEvaluationContext(constant(undefined), constant(undefined));
        assert.strictEqual(context.trustsPackageState({}), false);
    });
});
