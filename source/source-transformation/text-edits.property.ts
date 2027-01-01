import assert from 'node:assert';
import { assert as assertProperty, property as defineProperty, string } from 'fast-check';
import { suite, test } from 'mocha';
import { buildTextTransformMap } from './text-edits.ts';

suite('source text transformations', function () {
    test('reconstructs edited text and maps every retained range to identical source text', async function () {
        await assertProperty(defineProperty(string(), string(), function (original, expected) {
            const transformed = buildTextTransformMap(original, expected);
            assert.strictEqual(transformed.transformedCode, expected);
            for (const range of transformed.atoms) {
                assert.strictEqual(
                    expected.slice(range.newStart, range.newStart + range.originalEnd - range.originalStart),
                    original.slice(range.originalStart, range.originalEnd)
                );
            }
        }));
    });
});
