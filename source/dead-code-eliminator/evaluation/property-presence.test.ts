import assert from 'node:assert';
import { suite, test } from 'mocha';
import { createBoundedEvaluationContext } from '../../test-libraries/bounded-evaluation-context.ts';
import { createProject } from '../../test-libraries/typescript-project.ts';
import { dataSlot, type Allocation } from './abstract-value.ts';
import { createOrdinaryRecord } from './allocated-record.ts';
import type { EvaluationContext } from './evaluation-context.ts';
import { propertyPresence } from './property-presence.ts';

const persistent: Allocation = {};

function trustingContext(): EvaluationContext {
    return {
        ...createBoundedEvaluationContext(0, 100),
        trustsPackageState(allocation) {
            return allocation === persistent;
        }
    };
}

suite('property presence', function () {
    test('tests the presence of slots through the journal', function () {
        const context = trustingContext();
        const site = createProject().createSourceFile('input.js', 'export {};');
        const record = createOrdinaryRecord(persistent, null);
        record.defineSlot('plain', dataSlot({ value: 1 }));
        assert.deepStrictEqual(
            [ 'plain', 'other' ].map(function (key) {
                return propertyPresence({ value: record }, key, site, context);
            }),
            [ true, false ]
        );
    });
});
