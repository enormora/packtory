import assert from 'node:assert';
import { suite, test } from 'mocha';
import { SyntaxKind, type Node as TypeScriptMorphNode } from 'ts-morph';
import { assertDefined } from '../test-libraries/deep-subset-assertion.ts';
import { createProject } from '../test-libraries/typescript-project.ts';
import { importBindingOf, importedExportName, isTypeOnlyImport } from './import-binding.ts';

function declarationOfValue(content: string): TypeScriptMorphNode {
    const sourceFile = createProject().createSourceFile('index.ts', content);
    const identifier = sourceFile.getDescendantsOfKind(SyntaxKind.Identifier).find(function (node) {
        return node.getText() === 'value';
    });
    assertDefined(identifier);
    return identifier.getParentOrThrow();
}

suite('import binding', function () {
    for (
        const [ kind, content ] of [
            [ 'a default import', 'import value from "library";' ],
            [ 'a named import', 'import { value } from "library";' ],
            [ 'a namespace import', 'import * as value from "library";' ]
        ] as const
    ) {
        test(`recognizes ${kind}`, function () {
            const declaration = declarationOfValue(content);

            assert.strictEqual(importBindingOf(declaration), declaration);
        });
    }

    test('does not recognize a variable declaration', function () {
        assert.strictEqual(importBindingOf(declarationOfValue('const value = 1;')), undefined);
    });

    test('does not recognize a missing node', function () {
        assert.strictEqual(importBindingOf(undefined), undefined);
    });

    for (
        const [ content, expected ] of [
            [ 'import value from "library";', 'default' ],
            [ 'import { original as value } from "library";', 'original' ],
            [ 'import { "quoted-name" as value } from "library";', 'quoted-name' ],
            [ 'import * as value from "library";', undefined ]
        ] as const
    ) {
        test(`reads the exported name behind ${content}`, function () {
            const binding = importBindingOf(declarationOfValue(content));
            assertDefined(binding);

            assert.strictEqual(importedExportName(binding), expected);
        });
    }

    for (
        const [ content, expected ] of [
            [ 'import { value } from "library";', false ],
            [ 'import value from "library";', false ],
            [ 'import { type value } from "library";', true ],
            [ 'import type { value } from "library";', true ],
            [ 'import type value from "library";', true ],
            [ 'const value = 1;', false ]
        ] as const
    ) {
        test(`reports ${expected ? 'a type-only' : 'no type-only'} import for ${content}`, function () {
            assert.strictEqual(isTypeOnlyImport(declarationOfValue(content)), expected);
        });
    }
});
