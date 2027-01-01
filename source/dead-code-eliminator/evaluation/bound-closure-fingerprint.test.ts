import assert from 'node:assert';
import { suite, test } from 'mocha';
import { createProject } from '../../test-libraries/typescript-project.ts';
import { createLocalScope } from './evaluation-context.ts';
import { createBoundClosureValue, createClosureValue } from './function-object.ts';
import { createIdentityNumbering, fingerprintInputs } from './input-fingerprint.ts';
import { createOrdinaryRecord } from './object-model.ts';

suite('bound closure fingerprints', function () {
    test('distinguishes closures that are bound to different receivers', function () {
        const fresh = {};
        const source = createProject().createSourceFile('input.js', 'function target() {}');
        const target = createClosureValue(
            source.getFunctionOrThrow('target'),
            createLocalScope(new Map()),
            undefined,
            {}
        );
        const number = createIdentityNumbering();
        const slots = { name: { value: 'bound target' }, length: { value: 0 } };
        const [ first, second ] = [ createOrdinaryRecord({}, null), createOrdinaryRecord({}, null) ].map(
            function (receiver) {
                const bound = { thisValue: { value: receiver }, values: [] };
                return fingerprintInputs([ createBoundClosureValue(target.value, bound, slots, fresh) ], fresh, number);
            }
        );

        assert.notStrictEqual(first?.key, second?.key);
    });
});
