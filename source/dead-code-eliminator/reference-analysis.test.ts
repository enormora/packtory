import assert from 'node:assert';
import { suite, test } from 'mocha';
import { SyntaxKind, type Identifier, type SourceFile, type ts } from 'ts-morph';
import { createProject } from '../test-libraries/typescript-project.ts';
import { bindingReferenceTargets } from './binding-references.ts';

type ReferenceQueries = { readonly name: Identifier; readonly queries: () => number; };

function observeReferenceQueries(name: Identifier): ReferenceQueries {
    const source = name.getSourceFile();
    const project = source.getProject();
    const service = project.getLanguageService().compilerObject;
    let queries = 0;
    const compilerObject: Pick<ts.LanguageService, 'getReferencesAtPosition'> = {
        getReferencesAtPosition(filePath, position) {
            queries += 1;
            return service.getReferencesAtPosition(filePath, position);
        }
    };
    const observedSource = {
        getFilePath: source.getFilePath.bind(source),
        getProject() {
            return {
                getSourceFileOrThrow: project.getSourceFileOrThrow.bind(project),
                getLanguageService() {
                    return { compilerObject };
                }
            };
        }
    };
    return {
        name: new Proxy(name, {
            get(target, property) {
                if (property === 'getSourceFile') {
                    return function () {
                        return observedSource;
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

type CrossFileReferenceFixture = { readonly source: SourceFile; readonly consumer: SourceFile; };

function createCrossFileReferenceFixture(): CrossFileReferenceFixture {
    const project = createProject({
        withFiles: [
            { filePath: '/source/provider.js', content: 'export const value=1;' },
            { filePath: '/source/index.js', content: 'import {value} from "./provider.js";value;' }
        ]
    });
    return {
        source: project.getSourceFileOrThrow('/source/provider.js'),
        consumer: project.getSourceFileOrThrow('/source/index.js')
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
        const { source, consumer } = createCrossFileReferenceFixture();
        const observed = observeReferenceQueries(
            source
                .getVariableDeclarationOrThrow('value')
                .getNameNode()
                .asKindOrThrow(SyntaxKind.Identifier)
        );
        const targets = bindingReferenceTargets(observed.name);
        assert.deepStrictEqual(targets, [
            source.getVariableDeclarationOrThrow('value').getNameNode(),
            consumer.getImportDeclarations()[0]?.getNamedImports()[0]?.getNameNode(),
            consumer.getFirstDescendantByKindOrThrow(SyntaxKind.ExpressionStatement).getExpression()
        ]);
        for (let iteration = 1; iteration < 64; iteration += 1) {
            assert.strictEqual(bindingReferenceTargets(observed.name), targets);
        }
        assert.strictEqual(observed.queries(), 1);
        consumer.replaceWithText('export {};');
        assert.deepStrictEqual(bindingReferenceTargets(observed.name), [
            source
                .getVariableDeclarationOrThrow('value')
                .getNameNode()
        ]);
        assert.strictEqual(observed.queries(), 2);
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
