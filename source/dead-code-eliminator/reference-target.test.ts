import assert from 'node:assert';
import { suite, test } from 'mocha';
import { SyntaxKind } from 'ts-morph';
import { createProject } from '../test-libraries/typescript-project.ts';
import { referenceAliasName, referenceDeclaresBinding, referenceMayUseBinding } from './reference-target.ts';

suite('reference targets', function () {
    suite('binding identities', function () {
        test('resolves shorthand properties to their value bindings', function () {
            const source = createProject().createSourceFile(
                'input.ts',
                'const value={};const other={};const read={value,other};'
            );
            const binding = source.getVariableDeclarationOrThrow('value');
            const properties = source.getDescendantsOfKind(SyntaxKind.ShorthandPropertyAssignment);
            assert.deepStrictEqual(
                properties.map(function (property) {
                    return referenceMayUseBinding(property.getNameNode(), binding);
                }),
                [ true, false ]
            );
        });

        test('keeps non-identifier export references conservative even when they resolve to another binding', function () {
            const source = createProject().createSourceFile(
                'input.ts',
                'const binding={};const other={};export {other as "public value"};'
            );
            const declaration = source.getVariableDeclarationOrThrow('binding');
            const reference = source.getFirstDescendantByKindOrThrow(SyntaxKind.StringLiteral);
            assert.strictEqual(referenceMayUseBinding(reference, declaration), true);
        });

        test('does not treat unnamed function return types as declaration names', function () {
            const source = createProject().createSourceFile('input.ts', 'export default function (): Result {}');
            const read = source.getFirstDescendantByKindOrThrow(SyntaxKind.Identifier);
            assert.strictEqual(referenceDeclaresBinding(read), false);
        });

        test('keeps anonymous default export keywords outside binding names', function () {
            const source = createProject().createSourceFile('input.ts', 'export default function(){}');
            const keyword = source.getFirstDescendantByKindOrThrow(SyntaxKind.DefaultKeyword);
            assert.strictEqual(referenceDeclaresBinding(keyword), false);
        });

        test('does not treat uninitialized names as alias reads', function () {
            const source = createProject().createSourceFile('input.ts', 'let value;');
            const name = source.getVariableDeclarationOrThrow('value').getNameNode();
            assert.strictEqual(referenceAliasName(name), undefined);
        });

        test('does not treat a name with an initializer as an alias read', function () {
            const source = createProject().createSourceFile('input.ts', 'const value = other;');
            const declaration = source.getVariableDeclarationOrThrow('value');
            assert.strictEqual(referenceAliasName(declaration.getNameNode()), undefined);
            assert.strictEqual(referenceAliasName(declaration.getInitializerOrThrow()), declaration.getNameNode());
        });
    });

    for (
        const [ content, expected ] of [
            [ 'const binding={};const read=42;', true ],
            [ 'const binding={};const read=missing;', true ],
            [ 'const binding={};const read=binding;', true ],
            [ 'const binding={};const other={};const read=other;', false ]
        ] as const
    ) {
        test(`resolves possible binding observations in ${content}`, function () {
            const source = createProject().createSourceFile('input.ts', content);
            const binding = source.getVariableDeclarationOrThrow('binding');
            const read = source.getVariableDeclarationOrThrow('read').getInitializerOrThrow();
            assert.strictEqual(referenceMayUseBinding(read, binding), expected);
        });
    }

    test('follows imported aliases to their defining binding', function () {
        const project = createProject({
            withFiles: [
                { filePath: '/source/provider.js', content: 'export const binding={};' },
                {
                    filePath: '/source/index.js',
                    content: 'import {binding as local} from "./provider.js";const read=local;'
                }
            ]
        });
        const binding = project.getSourceFileOrThrow('/source/provider.js').getVariableDeclarationOrThrow('binding');
        const read = project
            .getSourceFileOrThrow('/source/index.js')
            .getVariableDeclarationOrThrow('read')
            .getInitializerOrThrow();
        assert.strictEqual(referenceMayUseBinding(read, binding), true);
    });
});
