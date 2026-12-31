import assert from 'node:assert';
import { suite, test } from 'mocha';
import { SyntaxKind } from 'ts-morph';
import { createProject } from '../../test-libraries/typescript-project.ts';
import { namespaceDeclarationOf } from './namespace-declaration.ts';

suite('namespace declarations', function () {
    for (
        const [ content, kind ] of [
            [ 'const value={};', SyntaxKind.VariableDeclaration ],
            [ 'import * as value from "library";', SyntaxKind.NamespaceImport ],
            [ 'import value from "library";', SyntaxKind.ImportClause ],
            [ 'import {value} from "library";', SyntaxKind.ImportSpecifier ]
        ] as const
    ) {
        test(`accepts the declaration in ${content}`, function () {
            const declaration = createProject()
                .createSourceFile('input.ts', content)
                .getFirstDescendantByKindOrThrow(kind);
            assert.strictEqual(namespaceDeclarationOf(declaration), declaration);
        });
    }

    test('rejects declarations that do not bind namespace values', function () {
        const source = createProject().createSourceFile('input.ts', 'export function factory(){return 42;}');
        assert.strictEqual(namespaceDeclarationOf(source.getFunctionOrThrow('factory')), undefined);
    });
});
