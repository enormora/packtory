import assert from 'node:assert';
import { suite, test } from 'mocha';
import type { Node as TypeScriptMorphNode } from 'ts-morph';
import { createProject } from '../../test-libraries/typescript-project.ts';
import {
    bindingIdentifier,
    buildDeclarationNodeIndex,
    buildNodesByIdentifier,
    type IndexedFileBindingSet,
    type DeclarationNodeIndex
} from './binding-identifier.ts';
import type { BindingDescriptor } from './binding-extractor.ts';

function descriptor(filePath: string, name: string): BindingDescriptor {
    const project = createProject({ withFiles: [ { filePath, content: `const ${name} = 1;` } ] });
    const declaration = project.getSourceFileOrThrow(filePath).getVariableDeclarationOrThrow(name);
    return {
        name,
        declarationNode: declaration,
        referenceNode: declaration,
        statement: declaration.getVariableStatementOrThrow(),
        isExported: false
    };
}

function fileBindings(inputFilePath: string, bindings: readonly BindingDescriptor[]): IndexedFileBindingSet {
    return {
        inputFilePath,
        parsedInputFilePath: inputFilePath,
        targetFilePath: inputFilePath,
        referencesBySpecifier: new Map(),
        bindings
    };
}

type CompanionIndexFixtureOptions = {
    readonly declarationBindingName: string;
    readonly declarationFilePath: string;
    readonly runtimeBindingName: string;
};

type CompanionIndexFixture = {
    readonly declarationNode: TypeScriptMorphNode;
    readonly index: DeclarationNodeIndex;
};

function companionIndexFixture(options: CompanionIndexFixtureOptions): CompanionIndexFixture {
    const runtimeBinding = descriptor('/source/shared.js', options.runtimeBindingName);
    const declarationBinding = descriptor(options.declarationFilePath, options.declarationBindingName);

    return {
        declarationNode: declarationBinding.declarationNode,
        index: buildDeclarationNodeIndex([
            fileBindings('/source/shared.js', [ runtimeBinding ]),
            fileBindings(options.declarationFilePath, [ declarationBinding ])
        ])
    };
}

suite('binding-id', function () {
    test('bindingIdentifier joins the file path and name with a double colon delimiter', function () {
        assert.strictEqual(bindingIdentifier('/source/a.ts', 'foo'), '/source/a.ts::foo');
    });

    test('buildDeclarationNodeIndex maps every declaration node to its binding id', function () {
        const bindingA = descriptor('/source/a.ts', 'a');
        const bindingB = descriptor('/source/a.ts', 'b');
        const index = buildDeclarationNodeIndex([ fileBindings('/source/a.ts', [ bindingA, bindingB ]) ]);
        assert.strictEqual(index.identifiersByNode.size, 2);
        assert.deepStrictEqual(index.identifiersByNode.get(bindingA.declarationNode), [
            '/source/a.ts::a'
        ]);

        assert.deepStrictEqual(index.identifiersByNode.get(bindingB.declarationNode), [
            '/source/a.ts::b'
        ]);
    });

    test('buildDeclarationNodeIndex maps declaration companions to same-named runtime bindings', function () {
        const { declarationNode, index } = companionIndexFixture({
            declarationBindingName: 'configuration',
            declarationFilePath: '/source/shared.d.ts',
            runtimeBindingName: 'configuration'
        });

        assert.deepStrictEqual(index.identifiersByNode.get(declarationNode), [
            '/source/shared.d.ts::configuration',
            '/source/shared.js::configuration'
        ]);
        assert.deepStrictEqual(index.identifiersByFileAndName.get('/source/shared.d.ts')?.get('configuration'), [
            '/source/shared.d.ts::configuration',
            '/source/shared.js::configuration'
        ]);
        assert.deepStrictEqual(index.runtimeCompanionIdentifiers, new Set([ '/source/shared.js::configuration' ]));
    });

    test('buildDeclarationNodeIndex ignores declaration companions without a same-named runtime binding', function () {
        const { declarationNode, index } = companionIndexFixture({
            declarationBindingName: 'configuration',
            declarationFilePath: '/source/shared.d.ts',
            runtimeBindingName: 'other'
        });

        assert.deepStrictEqual(index.identifiersByNode.get(declarationNode), [
            '/source/shared.d.ts::configuration'
        ]);
        assert.deepStrictEqual(index.runtimeCompanionIdentifiers, new Set());
    });

    suite('ambiguous declaration companions', function () {
        for (const extensions of [ [ 'mjs', 'cjs' ], [ 'cjs', 'mjs' ] ] as const) {
            for (const firstName of [ 'configuration', 'other' ]) {
                test(`keeps the first companion match for ${extensions.join(',')} with ${firstName}`, function () {
                    const [ first, second ] = extensions;
                    const index = buildDeclarationNodeIndex([
                        fileBindings(`/source/shared.${first}`, [ descriptor(`/source/shared.${first}`, firstName) ]),
                        fileBindings(`/source/shared.${second}`, [
                            descriptor(`/source/shared.${second}`, 'configuration')
                        ]),
                        fileBindings('/source/shared.d.ts', [ descriptor('/source/shared.d.ts', 'configuration') ])
                    ]);
                    assert.deepStrictEqual(
                        index.identifiersByFileAndName.get('/source/shared.d.ts')?.get('configuration'),
                        firstName === 'configuration'
                            ? [ '/source/shared.d.ts::configuration', `/source/shared.${first}::configuration` ]
                            : [ '/source/shared.d.ts::configuration' ]
                    );
                });
            }
        }
    });

    test('buildDeclarationNodeIndex ignores files without a declaration companion relationship', function () {
        const { declarationNode, index } = companionIndexFixture({
            declarationBindingName: 'configuration',
            declarationFilePath: '/source/shared.txt',
            runtimeBindingName: 'configuration'
        });

        assert.deepStrictEqual(index.identifiersByNode.get(declarationNode), [
            '/source/shared.txt::configuration'
        ]);
    });

    test('buildDeclarationNodeIndex maps parsed declaration source paths to target files', function () {
        const binding = descriptor('/authored/index.ts', 'api');

        const index = buildDeclarationNodeIndex([
            {
                inputFilePath: '/generated/index.js',
                parsedInputFilePath: '/virtual/index.js',
                targetFilePath: 'index.js',
                referencesBySpecifier: new Map(),
                bindings: [ binding ]
            }
        ]);

        assert.deepStrictEqual(index.identifiersByFileAndName.get('/authored/index.ts')?.get('api'), [
            'index.js::api'
        ]);
        assert.strictEqual(index.boundFileByParsedPath.get('/authored/index.ts')?.targetFilePath, 'index.js');
    });

    for (const path of [ '/input/a.ts', '/parsed/a.ts', 'a.js' ]) {
        test(`buildDeclarationNodeIndex finds the bindings of a file by ${path}`, function () {
            const index = buildDeclarationNodeIndex([
                {
                    ...fileBindings('/input/a.ts', [ descriptor('/declared/a.ts', 'a') ]),
                    parsedInputFilePath: '/parsed/a.ts',
                    targetFilePath: 'a.js'
                }
            ]);

            assert.deepStrictEqual(index.identifiersByFileAndName.get(path)?.get('a'), [ 'a.js::a' ]);
        });
    }

    test('buildNodesByIdentifier maps every binding id back to all of its reference nodes in order', function () {
        const first = descriptor('/source/a.ts', 'a');
        const second = descriptor('/source/a.ts', 'a');
        const nodes = buildNodesByIdentifier([ fileBindings('/source/a.ts', [ first, second ]) ]).get(
            '/source/a.ts::a'
        );

        assert.strictEqual(nodes?.length, 2);
        assert.strictEqual(nodes[0], first.referenceNode);
        assert.strictEqual(nodes[1], second.referenceNode);
    });
});
