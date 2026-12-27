import assert from 'node:assert';
import { suite, test } from 'mocha';
import { SyntaxKind, type Identifier } from 'ts-morph';
import { createProject } from '../test-libraries/typescript-project.ts';
import { bindingReferenceTargets } from './reference-target.ts';

type ReferenceQueries = { readonly name: Identifier; readonly queries: () => number; };

function observeReferenceQueries(name: Identifier): ReferenceQueries {
    let queries = 0;
    return {
        name: new Proxy(name, {
            get(target, property) {
                if (property === 'findReferences') {
                    return function () {
                        queries += 1;
                        return target.findReferences();
                    };
                }
                const value: unknown = Reflect.get(target, property, target);
                if (typeof value !== 'function') {
                    return value;
                }
                return function (...methodArguments: readonly unknown[]): unknown {
                    return Reflect.apply(value, target, methodArguments);
                };
            }
        }),
        queries() {
            return queries;
        }
    };
}

suite('binding reference analysis', function () {
    test('resolves local calls from an async function declaration', function () {
        const source = createProject().createSourceFile(
            '/source/index.ts',
            'export async function load() {}\nload();'
        );
        const declaration = source.getFunctionOrThrow('load');
        const call = source.getFirstDescendantByKindOrThrow(SyntaxKind.CallExpression);
        assert.deepStrictEqual(bindingReferenceTargets(declaration), [
            declaration.getNameNodeOrThrow(),
            call.getExpression()
        ]);
    });

    test('reuses cross-file reference results and switches to local spans after the import is removed', function () {
        const source = createProject({
            withFiles: [
                { filePath: '/source/provider.js', content: 'export const value=1;' },
                { filePath: '/source/index.js', content: 'import {value} from "./provider.js";value;' }
            ]
        })
            .getSourceFileOrThrow('/source/provider.js');
        const observed = observeReferenceQueries(
            source
                .getVariableDeclarationOrThrow('value')
                .getNameNode()
                .asKindOrThrow(SyntaxKind.Identifier)
        );
        const targets = bindingReferenceTargets(observed.name);
        assert.deepStrictEqual(
            targets.map(function (reference) {
                return reference.getText();
            }),
            [ 'value', 'value', 'value' ]
        );
        for (let iteration = 1; iteration < 64; iteration += 1) {
            assert.strictEqual(bindingReferenceTargets(observed.name), targets);
        }
        assert.strictEqual(observed.queries(), 1);
        source.getProject().getSourceFileOrThrow('/source/index.js').replaceWithText('export {};');
        assert.deepStrictEqual(bindingReferenceTargets(observed.name), [
            source
                .getVariableDeclarationOrThrow('value')
                .getNameNode()
        ]);
        assert.strictEqual(observed.queries(), 1);
    });

    test('returns no references for a name with no declaration', function () {
        const source = createProject().createSourceFile('/source/index.js', 'export const observed = missing;');
        const name = source.getVariableDeclarationOrThrow('observed').getInitializerIfKindOrThrow(
            SyntaxKind.Identifier
        );
        assert.deepStrictEqual(bindingReferenceTargets(name), []);
    });

    test('refreshes references after editing the binding source', function () {
        const source = createProject().createSourceFile('/source/index.js', 'const value=1;value;');
        const before = source.getVariableDeclarationOrThrow('value').getNameNode().asKindOrThrow(SyntaxKind.Identifier);
        assert.strictEqual(bindingReferenceTargets(before).length, 2);
        source.replaceWithText('const value=2;value;value;');
        const after = source.getVariableDeclarationOrThrow('value').getNameNode().asKindOrThrow(SyntaxKind.Identifier);
        assert.strictEqual(bindingReferenceTargets(after).length, 3);
    });
});
