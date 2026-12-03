import assert from 'node:assert';
import { suite, test } from 'mocha';
import type { SourceTextEdit } from '../../source-transformation/text-edits.ts';
import { createPackageBundle } from '../../test-libraries/package-evaluation-fixtures.ts';
import { specializeExpressions } from './expression-specialization.ts';

function specializedContents(content: string): readonly string[] {
    const sourceFile = createPackageBundle({
        analyzed: 'bundle',
        bundle: { 'index.js': `import { label } from 'color-lib';\n${content}\nexport {};` },
        dependency: { 'index.js': 'export function label() { return "abc"; }' },
        entry: 'index.js'
    });
    const edits: SourceTextEdit[] = [];
    specializeExpressions({
        sourceFile,
        transformations: [],
        applyEdits(applied) {
            edits.push(...applied);
        },
        originalLineFor() {
            return 0;
        }
    });
    return edits.map(function (edit) {
        return `${sourceFile.getFullText().slice(edit.start, edit.end)} -> ${edit.content}`;
    });
}

suite('package chain specialization', function () {
    test('specializes the outermost link of a package chain', function () {
        assert.deepStrictEqual(specializedContents('use(label().length);'), [ 'label().length -> (3)' ]);
    });

    for (const content of [ 'use(label().length.missing());', 'use(label().length[key]);' ]) {
        test(`does not interpret packages again for a receiver within ${content}`, function () {
            assert.deepStrictEqual(specializedContents(content), []);
        });
    }

    test('interprets packages for the key of an element access', function () {
        assert.deepStrictEqual(specializedContents('use(items[label().length]);'), [ 'label().length -> (3)' ]);
    });

    test('interprets packages within a receiver that is not a package chain', function () {
        assert.deepStrictEqual(specializedContents('use([ label().length ][0].missing());'), [
            '[ label().length ][0] -> (3)'
        ]);
    });
});
