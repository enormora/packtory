import assert from 'node:assert';
import { SyntaxKind, type Node as TypeScriptMorphNode, type SourceFile } from 'ts-morph';
import { suite, test } from 'mocha';
import { indexArtifactReferences } from '../../dependency-scanner/artifact-module-reference.ts';
import { createProject } from '../../test-libraries/typescript-project.ts';
import { collectIdentifierTargets } from './identifier-target-collector.ts';
import type { DeclarationNodeIndex } from './binding-identifier.ts';

function rootSourceFile(content: string): SourceFile {
    const project = createProject({ withFiles: [ { filePath: 'index.ts', content } ] });
    return project.getSourceFileOrThrow('index.ts');
}

function emptyIndex(): DeclarationNodeIndex {
    return {
        runtimeCompanionIdentifiers: new Set(),
        identifiersByNode: new Map(),
        identifiersByFileAndName: new Map(),
        identifiersByTargetFileAndName: new Map(),
        boundFileByParsedPath: new Map()
    };
}

function indexedDeclaration(
    sourceFile: SourceFile
): DeclarationNodeIndex {
    const statement = sourceFile.getStatements()[0];
    if (statement === undefined) {
        throw new Error('expected statement at offset 0');
    }
    const declaration = statement.getFirstDescendantByKindOrThrow(SyntaxKind.VariableDeclaration);
    return {
        runtimeCompanionIdentifiers: new Set(),
        identifiersByNode: new Map<TypeScriptMorphNode, readonly string[]>([ [ declaration, [ '/index.ts::x' ] ] ]),
        identifiersByFileAndName: new Map(),
        identifiersByTargetFileAndName: new Map(),
        boundFileByParsedPath: new Map()
    };
}

function collectImportTargets(content: string, declarationIndex: DeclarationNodeIndex): Set<string> {
    const project = createProject({ withFiles: [ { filePath: '/source/index.js', content } ] });
    const sourceFile = project.getSourceFileOrThrow('/source/index.js');
    const importSpecifier = sourceFile.getFirstDescendantByKindOrThrow(SyntaxKind.ImportSpecifier);
    return collectIdentifierTargets(importSpecifier, declarationIndex, undefined);
}

function registerRelativeImportTests(): void {
    test('collectIdentifierTargets maps named import specifiers to relative runtime exports', function () {
        const targets = collectImportTargets(
            'import { configuration as localConfig } from "./shared.js";\nconst api = localConfig;',
            {
                runtimeCompanionIdentifiers: new Set(),
                identifiersByNode: new Map(),
                identifiersByFileAndName: new Map([
                    [ '/source/shared.js', new Map([ [ 'configuration', [ '/source/shared.js::configuration' ] ] ]) ]
                ]),
                identifiersByTargetFileAndName: new Map([
                    [ 'shared.js', new Map([ [ 'configuration', [ '/source/shared.js::configuration' ] ] ]) ]
                ]),
                boundFileByParsedPath: new Map([
                    [ '/source/index.js', {
                        targetFilePath: 'index.js',
                        referencesBySpecifier: indexArtifactReferences([
                            {
                                type: 'local-code',
                                sourceSpecifier: './wrong.js',
                                emittedSpecifier: './wrong.js',
                                targetFilePath: 'wrong.js'
                            },
                            {
                                type: 'local-code',
                                sourceSpecifier: './shared.js',
                                emittedSpecifier: './shared.js',
                                targetFilePath: 'shared.js'
                            },
                            {
                                type: 'local-code',
                                sourceSpecifier: './second.js',
                                emittedSpecifier: './shared.js',
                                targetFilePath: 'other.js'
                            }
                        ])
                    } ]
                ])
            }
        );

        assert.deepStrictEqual(targets, new Set([ '/source/shared.js::configuration' ]));
    });

    test('collectIdentifierTargets does not map relative asset imports to exported bindings', function () {
        const targets = collectImportTargets(
            'import { configuration } from "./configuration.json";\nconst api = configuration;',
            {
                runtimeCompanionIdentifiers: new Set(),
                identifiersByNode: new Map(),
                identifiersByFileAndName: new Map(),
                identifiersByTargetFileAndName: new Map([
                    [ 'config.json', new Map([ [ 'configuration', [ 'config.json::configuration' ] ] ]) ]
                ]),
                boundFileByParsedPath: new Map([
                    [ '/source/index.js', {
                        targetFilePath: 'index.js',
                        referencesBySpecifier: indexArtifactReferences([
                            {
                                type: 'local-asset',
                                sourceSpecifier: './configuration.json',
                                emittedSpecifier: './configuration.json',
                                targetFilePath: 'config.json'
                            }
                        ])
                    } ]
                ])
            }
        );

        assert.deepStrictEqual(targets, new Set());
    });

    test('collectIdentifierTargets does not map relative imports with missing target exports', function () {
        const targets = collectImportTargets(
            'import { configuration } from "./shared.js";\nconst api = configuration;',
            {
                runtimeCompanionIdentifiers: new Set(),
                identifiersByNode: new Map(),
                identifiersByFileAndName: new Map(),
                identifiersByTargetFileAndName: new Map(),
                boundFileByParsedPath: new Map([
                    [ '/source/index.js', {
                        targetFilePath: 'index.js',
                        referencesBySpecifier: indexArtifactReferences([
                            {
                                type: 'local-code',
                                sourceSpecifier: './shared.js',
                                emittedSpecifier: './shared.js',
                                targetFilePath: 'shared.js'
                            }
                        ])
                    } ]
                ])
            }
        );

        assert.deepStrictEqual(targets, new Set());
    });

    test('collectIdentifierTargets ignores relative imports when the importer has no target path', function () {
        const targets = collectImportTargets(
            'import { configuration } from "./shared.js";\nconst api = configuration;',
            {
                runtimeCompanionIdentifiers: new Set(),
                identifiersByNode: new Map(),
                identifiersByFileAndName: new Map(),
                identifiersByTargetFileAndName: new Map([
                    [ 'shared.js', new Map([ [ 'configuration', [ 'shared.js::configuration' ] ] ]) ]
                ]),
                boundFileByParsedPath: new Map()
            }
        );

        assert.deepStrictEqual(targets, new Set());
    });
}

suite('identifier-target-collector', function () {
    test('collects dynamic import exports from the referenced file in a multi-file project', function () {
        const importerPath = '/source/index.js';
        const targetPath = '/source/value.js';
        const project = createProject({
            withFiles: [
                { filePath: importerPath, content: 'export const api = import("./value.js");' },
                { filePath: targetPath, content: 'export const value = 1;' }
            ]
        });
        const importer = project.getSourceFileOrThrow(importerPath);
        const target = project.getSourceFileOrThrow(targetPath);
        const declaration = target.getVariableDeclarationOrThrow('value');
        const targets = collectIdentifierTargets(importer, {
            ...emptyIndex(),
            identifiersByNode: new Map([ [ declaration, [ 'value.js::value' ] ] ]),
            boundFileByParsedPath: new Map([
                [ importerPath, {
                    targetFilePath: 'index.js',
                    referencesBySpecifier: indexArtifactReferences([ {
                        type: 'local-code',
                        sourceSpecifier: './value.js',
                        emittedSpecifier: './value.js',
                        targetFilePath: 'value.js'
                    } ])
                } ],
                [ targetPath, {
                    targetFilePath: 'value.js',
                    referencesBySpecifier: indexArtifactReferences([])
                } ]
            ])
        }, undefined);

        assert.deepStrictEqual(targets, new Set([ 'value.js::value' ]));
    });

    test('collectIdentifierTargets returns an empty set when the root has no identifiers', function () {
        assert.deepStrictEqual(
            collectIdentifierTargets(rootSourceFile(''), emptyIndex(), undefined),
            new Set<string>()
        );
    });

    test('collectIdentifierTargets returns an empty set when no identifier matches a known declaration', function () {
        const sourceFile = rootSourceFile('const x = 1;\nconsole.log(x);');

        assert.deepStrictEqual(collectIdentifierTargets(sourceFile, emptyIndex(), undefined), new Set<string>());
    });

    test('collectIdentifierTargets maps each identifier symbol back to its declaration id when indexed', function () {
        const sourceFile = rootSourceFile('const x = 1;\nconst y = x;');
        const declarationIndex = indexedDeclaration(sourceFile);

        const targets = collectIdentifierTargets(sourceFile, declarationIndex, undefined);

        assert.strictEqual(targets.has('/index.ts::x'), true);
    });

    test('collectIdentifierTargets follows shorthand property assignments to the referenced symbol', function () {
        const sourceFile = rootSourceFile('const x = 1;\nconst obj = { x };');
        const declarationIndex = indexedDeclaration(sourceFile);
        const objectStatement = sourceFile.getStatements()[1];
        if (objectStatement === undefined) {
            assert.fail('expected obj declaration statement');
        }

        const targets = collectIdentifierTargets(objectStatement, declarationIndex, undefined);

        assert.strictEqual(targets.has('/index.ts::x'), true);
    });

    test('collectIdentifierTargets falls back to declaration path and binding name', function () {
        const sourceFile = rootSourceFile('const x = 1;\nconst y = x;');
        const statement = sourceFile.getVariableDeclarationOrThrow('y').getVariableStatementOrThrow();
        const targets = collectIdentifierTargets(statement, {
            runtimeCompanionIdentifiers: new Set(),
            identifiersByNode: new Map(),
            identifiersByFileAndName: new Map([
                [ sourceFile.getFilePath(), new Map([ [ 'x', [ '/external.ts::x' ] ] ]) ]
            ]),
            identifiersByTargetFileAndName: new Map(),
            boundFileByParsedPath: new Map()
        }, undefined);

        assert.deepStrictEqual(targets, new Set([ '/external.ts::x' ]));
    });

    registerRelativeImportTests();

    test('collectIdentifierTargets maps emitted js imports to ts source identity exports by target path', function () {
        const project = createProject({
            withFiles: [
                {
                    filePath: '/source/file-manager/file-manager.ts',
                    content: 'import { isExecutableFileMode } from "./permissions.js";\n'
                }
            ]
        });
        const sourceFile = project.getSourceFileOrThrow('/source/file-manager/file-manager.ts');
        const importSpecifier = sourceFile.getFirstDescendantByKindOrThrow(SyntaxKind.ImportSpecifier);
        const bindingIdentifiers = [ '/source/file-manager/permissions.ts::isExecutableFileMode' ];
        const declarationIndex: DeclarationNodeIndex = {
            runtimeCompanionIdentifiers: new Set(),
            identifiersByNode: new Map(),
            identifiersByFileAndName: new Map([
                [
                    '/source/file-manager/permissions.ts',
                    new Map([ [ 'isExecutableFileMode', bindingIdentifiers ] ])
                ]
            ]),
            identifiersByTargetFileAndName: new Map([
                [
                    'file-manager/permissions.js',
                    new Map([ [ 'isExecutableFileMode', bindingIdentifiers ] ])
                ]
            ]),
            boundFileByParsedPath: new Map([
                [ '/source/file-manager/file-manager.ts', {
                    targetFilePath: 'file-manager/file-manager.js',
                    referencesBySpecifier: indexArtifactReferences([
                        {
                            type: 'local-code',
                            sourceSpecifier: './permissions',
                            emittedSpecifier: './permissions.js',
                            targetFilePath: 'file-manager/permissions.js'
                        }
                    ])
                } ],
                [ '/source/file-manager/permissions.ts', {
                    targetFilePath: 'file-manager/permissions.js',
                    referencesBySpecifier: indexArtifactReferences([])
                } ]
            ])
        };
        const targets = collectIdentifierTargets(importSpecifier, declarationIndex, undefined);

        assert.deepStrictEqual(
            targets,
            new Set([ '/source/file-manager/permissions.ts::isExecutableFileMode' ])
        );
    });

    test('collectIdentifierTargets does not map named imports from external modules', function () {
        const project = createProject({
            withFiles: [
                {
                    filePath: '/source/index.js',
                    content: 'import { configuration } from "shared";\nconst api = configuration;'
                }
            ]
        });
        const sourceFile = project.getSourceFileOrThrow('/source/index.js');
        const importSpecifier = sourceFile.getFirstDescendantByKindOrThrow(SyntaxKind.ImportSpecifier);
        const targets = collectIdentifierTargets(importSpecifier, {
            runtimeCompanionIdentifiers: new Set(),
            identifiersByNode: new Map(),
            identifiersByFileAndName: new Map([ [
                '/source/shared',
                new Map([ [ 'configuration', [ '/source/shared::configuration' ] ] ])
            ] ]),
            identifiersByTargetFileAndName: new Map(),
            boundFileByParsedPath: new Map()
        }, undefined);

        assert.deepStrictEqual(targets, new Set());
    });

    test('collectIdentifierTargets does not map bare imports through malformed local references', function () {
        const targets = collectImportTargets('import { configuration } from "shared";\nconst api = configuration;', {
            runtimeCompanionIdentifiers: new Set(),
            identifiersByNode: new Map(),
            identifiersByFileAndName: new Map(),
            identifiersByTargetFileAndName: new Map([
                [ 'shared.js', new Map([ [ 'configuration', [ 'shared.js::configuration' ] ] ]) ]
            ]),
            boundFileByParsedPath: new Map([
                [ '/source/index.js', {
                    targetFilePath: 'index.js',
                    referencesBySpecifier: indexArtifactReferences([
                        {
                            type: 'local-code',
                            sourceSpecifier: 'shared',
                            emittedSpecifier: 'shared',
                            targetFilePath: 'shared.js'
                        }
                    ])
                } ]
            ])
        });

        assert.deepStrictEqual(targets, new Set());
    });
});
