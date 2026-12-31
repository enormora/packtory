import assert from 'node:assert';
import { suite, test } from 'mocha';
import { SyntaxKind, type Node as TypeScriptMorphNode, type ReferenceEntry } from 'ts-morph';
import { createProject } from '../test-libraries/typescript-project.ts';
import { assertDefined } from '../test-libraries/deep-subset-assertion.ts';
import { createBindingReferenceResolver, referenceTarget } from './binding-references.ts';

function targetOf(reference: ReferenceEntry): TypeScriptMorphNode {
    return referenceTarget({ source: reference.getSourceFile(), span: reference.compilerObject.textSpan });
}

suite('binding references', function () {
    for (const populated of [ true, false ]) {
        test(`caches and deduplicates binding references when populated is ${populated}`, function () {
            const source = createProject().createSourceFile('input.ts', 'const value=1;const observed=value;');
            const name = source.getVariableDeclarationOrThrow('value').getNameNode().asKindOrThrow(
                SyntaxKind.Identifier
            );
            const read = source.getVariableDeclarationOrThrow('observed').getInitializerOrThrow();
            let reads = 0;
            const references = createBindingReferenceResolver(function (binding) {
                assert.strictEqual(binding, name);
                reads += 1;
                assert.strictEqual(reads, 1);
                return populated ? [ name, name, read, read, undefined ] : [];
            });
            const result = references(name);
            assert.deepStrictEqual(result, populated ? [ read, undefined ] : []);
            assert.strictEqual(references(name), result);
            assert.strictEqual(reads, 1);
        });
    }

    test('resolves saved spans after referenced nodes move', function () {
        const source = createProject().createSourceFile('index.js', 'const first=1;first;');
        const name = source.getVariableDeclarationOrThrow('first').getNameNode().asKindOrThrow(
            SyntaxKind.Identifier
        );
        const reference = name.findReferences()[0]?.getReferences()[0];
        assertDefined(reference);
        const previous = reference.getNode();
        source.insertStatements(0, 'const other=0;');
        assert.strictEqual(previous.wasForgotten(), false);
        assert.strictEqual(previous.getText(), 'first');
        assert.strictEqual(targetOf(reference).getText(), 'other');
    });

    test('resolves a matching span to the original binding node', function () {
        const source = createProject().createSourceFile('index.js', 'const value=1;value;');
        const name = source.getVariableDeclarationOrThrow('value').getNameNode().asKindOrThrow(
            SyntaxKind.Identifier
        );
        const reference = name.findReferences()[0]?.getReferences()[0];
        assertDefined(reference);
        assert.strictEqual(targetOf(reference), name);
    });

    test('returns the source boundary for a reference whose text was removed', function () {
        const source = createProject().createSourceFile('input.ts', 'const value = 1; value;');
        const name = source.getVariableDeclarationOrThrow('value').getNameNode().asKindOrThrow(SyntaxKind.Identifier);
        const reference = name.findReferences()[0]?.getReferences()[0];
        assertDefined(reference);
        source.replaceWithText('');
        assert.strictEqual(targetOf(reference), source);
    });

    test('resolves quoted export names whose reference spans omit the quotes', function () {
        const content = 'const value={};export {value as "public value"};';
        const source = createProject().createSourceFile('input.ts', content);
        const name = source.getVariableDeclarationOrThrow('value').getNameNode().asKindOrThrow(SyntaxKind.Identifier);
        const reference = name
            .findReferences()
            .flatMap(function (group) {
                return group.getReferences();
            })
            .find(function (entry) {
                return entry.getTextSpan().getLength() === 'public value'.length;
            });
        assertDefined(reference);
        assert.strictEqual(targetOf(reference).getText(), '"public value"');
    });

    test('resolves a short receiver without consuming its enclosing call', function () {
        const source = createProject().createSourceFile(
            'index.js',
            'const x=null; const unused=x?.method(console.log("no")); export const value=42;'
        );
        const name = source.getVariableDeclarationOrThrow('x').getNameNode().asKindOrThrow(SyntaxKind.Identifier);
        const references = name.findReferences();
        const read = references
            .flatMap(function (group) {
                return group.getReferences();
            })
            .find(function (reference) {
                return !reference.isWriteAccess();
            });
        assertDefined(read);
        assert.strictEqual(targetOf(read).getText(), 'x');
    });

    test('resolves an exported arrow binding without consuming its initializer', function () {
        const source = createProject().createSourceFile('index.js', 'export const expression = () => ({});');
        const name = source.getVariableDeclarationOrThrow('expression').getNameNode().asKindOrThrow(
            SyntaxKind.Identifier
        );
        const references = name.findReferences();
        const definition = references[0]?.getReferences()[0];
        assertDefined(definition);
        assert.strictEqual(targetOf(definition).getText(), 'expression');
    });
});
