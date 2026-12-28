import assert from 'node:assert';
import { suite, test } from 'mocha';
import { createPackageCallSources, root, symbolCreation } from '../../test-libraries/package-call-summary-fixtures.ts';
import { symbolsCreatedIn } from './intrinsic-call.ts';

suite('intrinsic calls', function () {
    test('counts the symbols created within an evaluation', function () {
        const context = root();
        const other = root();
        const createSymbol = symbolCreation(createPackageCallSources().dependency);
        const before = symbolsCreatedIn(context.allocation);
        const first = createSymbol(context);
        const afterFirst = symbolsCreatedIn(context.allocation);
        createSymbol(context);

        assert.strictEqual(typeof first?.value, 'symbol');
        assert.deepStrictEqual(
            [ before, afterFirst, symbolsCreatedIn(context.allocation), symbolsCreatedIn(other.allocation) ],
            [ 0, 1, 2, 0 ]
        );
    });
});
