import assert from 'node:assert';
import { suite, test } from 'mocha';
import { reexportChain } from '../../test-libraries/package-chain-fixtures.ts';
import { createPackageEntry } from '../../test-libraries/package-module-fixture.ts';
import { packageExportBinding } from './package-export.ts';

suite('package exports', function () {
    for (
        const [ hops, provider ] of [
            [ 64, 'hop-64.js' ],
            [ 65, undefined ]
        ] as const
    ) {
        test(`follows ${hops} re-export hops only up to the limit`, function () {
            const binding = packageExportBinding(
                createPackageEntry(reexportChain(hops, 'export const value = 1;')),
                'value'
            );

            assert.strictEqual(binding?.getSourceFile().getBaseName(), provider);
        });
    }
});
