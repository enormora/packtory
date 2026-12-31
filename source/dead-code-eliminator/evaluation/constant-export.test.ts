import assert from 'node:assert';
import { suite, test } from 'mocha';
import { SyntaxKind } from 'ts-morph';
import { createProject } from '../../test-libraries/typescript-project.ts';
import { constantBinding } from './constant-export.ts';

suite('constant exports', function () {
    for (
        const [ content, kind, expected ] of [
            [ 'export const value=42;', SyntaxKind.VariableDeclaration, '42' ],
            [ 'const value;', SyntaxKind.VariableDeclaration, undefined ],
            [ 'let value=42;', SyntaxKind.VariableDeclaration, undefined ],
            [ 'function value(){}', SyntaxKind.FunctionDeclaration, undefined ],
            [ '{const value=42;}', SyntaxKind.VariableDeclaration, undefined ],
            [ 'for(const value=0;value<1;){break;}', SyntaxKind.VariableDeclaration, undefined ],
            [ 'export default 42;', SyntaxKind.ExportAssignment, '42' ],
            [ 'export = 42;', SyntaxKind.ExportAssignment, undefined ],
            [ 'namespace scope { export default 42; }', SyntaxKind.ExportAssignment, undefined ]
        ] as const
    ) {
        test(`finds supported initialization in ${content}`, function () {
            const source = createProject().createSourceFile('input.ts', content);
            const declaration = source.getFirstDescendantByKindOrThrow(kind);
            assert.strictEqual(constantBinding(declaration)?.expression.getText(), expected);
        });
    }
});
