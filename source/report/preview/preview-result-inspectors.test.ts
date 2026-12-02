import assert from 'node:assert';
import { suite, test } from 'mocha';
import { Result } from 'true-myth';
import { describePreviewResult } from './preview-result-inspectors.ts';

suite('preview-result-inspectors', function () {
    test('shows successful results without issues', function () {
        assert.deepStrictEqual(describePreviewResult(Result.ok([])), {
            resultType: 'success',
            previewable: true,
            issues: []
        });
    });

    test('shows a partial result when at least one package succeeds', function () {
        const result = Result.err(
            {
                type: 'partial',
                skipped: [],
                succeeded: [ { name: 'package-a' } ],
                failures: [ new Error('first'), new Error('second') ]
            } as const
        );

        assert.deepStrictEqual(describePreviewResult(result), {
            resultType: 'partial',
            previewable: true,
            issues: [ 'first', 'second' ]
        });
    });

    test('reports issues without a preview when every package fails', function () {
        const result = Result.err(
            {
                type: 'partial',
                skipped: [],
                succeeded: [],
                failures: [ new Error('failed') ]
            } as const
        );

        assert.deepStrictEqual(describePreviewResult(result), {
            resultType: 'partial',
            previewable: false,
            issues: [ 'failed' ]
        });
    });

    test('reports configuration issues without a preview', function () {
        assert.deepStrictEqual(
            describePreviewResult(Result.err({ type: 'configuration', issues: [ 'missing' ] })),
            { resultType: 'configuration', previewable: false, issues: [ 'missing' ] }
        );
    });

    test('reports failed checks without a preview', function () {
        assert.deepStrictEqual(
            describePreviewResult(Result.err({ type: 'checks', issues: [ 'failed' ] })),
            { resultType: 'checks', previewable: false, issues: [ 'failed' ] }
        );
    });
});
