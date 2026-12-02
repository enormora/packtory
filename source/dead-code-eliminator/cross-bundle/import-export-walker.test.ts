import assert from 'node:assert';
import { suite, test } from 'mocha';
import { linkedBundle } from '../../test-libraries/bundle-fixtures.ts';
import { createProject } from '../../test-libraries/typescript-project.ts';
import {
    indexArtifactReferences,
    type ArtifactModuleReference
} from '../../dependency-scanner/artifact-module-reference.ts';
import type { FileBindings } from '../reachability/binding-identifier.ts';
import { indexBundles, type IndexedBundle } from './bundle-index.ts';
import { walkCrossBundleStatements, type WalkContext } from './import-export-walker.ts';
import { createSeedStore, type SeedMap } from './seed-store.ts';

function emptyIndex(): ReadonlyMap<string, IndexedBundle> {
    return indexBundles([ { bundle: linkedBundle({ name: 'package-a' }), fileBindings: [] } ]);
}

type WalkFixtureOptions = Partial<Pick<WalkContext, 'indexed'>> & {
    readonly moduleReferences?: readonly ArtifactModuleReference[];
};

function walkContent(
    content: string,
    localReachable: ReadonlySet<string> = new Set(),
    overrides: WalkFixtureOptions = {}
): SeedMap {
    const project = createProject({ withFiles: [ { filePath: '/a/index.ts', content } ] });
    const sourceFile = project.getSourceFileOrThrow('/a/index.ts');
    const seedStore = createSeedStore();
    const { moduleReferences = [], ...context } = overrides;
    walkCrossBundleStatements(sourceFile, {
        indexed: emptyIndex(),
        originalLineFor(node) {
            return node.getStartLineNumber();
        },
        registerSeed: seedStore.register,
        sourceBundleName: 'package-a',
        inputFilePath: sourceFile.getFilePath(),
        sourceTargetFilePath: 'index.ts',
        linkedReferences: indexArtifactReferences(moduleReferences.filter(function (reference) {
            return reference.type === 'linked-code';
        })),
        localReachable,
        trace: undefined,
        ...context
    });
    return seedStore.seeds;
}

function indexedBundleWithFiles(files: readonly string[]): ReadonlyMap<string, IndexedBundle> {
    const project = createProject({
        withFiles: files.map(function (targetFilePath) {
            return { filePath: `/package-b/${targetFilePath}`, content: 'export const remote = 1;' };
        })
    });
    const fileBindings = files.map(function (targetFilePath): FileBindings {
        const sourceFile = project.getSourceFileOrThrow(`/package-b/${targetFilePath}`);
        const declaration = sourceFile.getVariableDeclarationOrThrow('remote');
        return {
            inputFilePath: `/package-b/${targetFilePath}`,
            parsedInputFilePath: `/package-b/${targetFilePath}`,
            targetFilePath,
            moduleReferences: [],
            bindings: [
                {
                    name: 'remote',
                    declarationNode: declaration,
                    referenceNode: declaration,
                    statement: declaration.getVariableStatementOrThrow(),
                    isExported: true
                }
            ],
            sourceFile,
            originalLineFor(node) {
                return node.getStartLineNumber();
            }
        };
    });
    return indexBundles([ { bundle: linkedBundle({ name: 'package-b' }), fileBindings } ]);
}

suite('import-export-walker', function () {
    test('walkCrossBundleStatements does nothing when the file has no import or export statements', function () {
        assert.strictEqual(walkContent('const x = 1;').size, 0);
    });

    test('walkCrossBundleStatements ignores imports whose specifier matches no indexed bundle', function () {
        assert.strictEqual(walkContent('import { x } from "external";', new Set([ 'x' ])).size, 0);
    });

    test('walkCrossBundleStatements ignores exports whose specifier matches no indexed bundle', function () {
        assert.strictEqual(walkContent('export { x } from "external";').size, 0);
    });

    test('walkCrossBundleStatements skips bare re-exports that have no module specifier', function () {
        assert.strictEqual(walkContent('function helper() { return 1; }\nexport { helper };').size, 0);
    });

    test('walkCrossBundleStatements ignores linked references whose package is not indexed', function () {
        const seeds = walkContent(
            'import { remote } from "package-b/remote.js";\nconsole.log(remote);',
            new Set([ 'index.ts::remote' ]),
            {
                moduleReferences: [
                    {
                        type: 'linked-code',
                        packageName: 'package-b',
                        sourceSpecifier: './remote.js',
                        emittedSpecifier: 'package-b/remote.js',
                        targetFilePath: 'remote.js'
                    }
                ]
            }
        );

        assert.strictEqual(seeds.size, 0);
    });

    test('walkCrossBundleStatements ignores linked references whose target file is not indexed', function () {
        const seeds = walkContent(
            'import { remote } from "package-b/missing.js";\nconsole.log(remote);',
            new Set([ 'index.ts::remote' ]),
            {
                indexed: indexedBundleWithFiles([ 'remote.js' ]),
                moduleReferences: [
                    {
                        type: 'linked-code',
                        packageName: 'package-b',
                        sourceSpecifier: './missing.js',
                        emittedSpecifier: 'package-b/missing.js',
                        targetFilePath: 'missing.js'
                    }
                ]
            }
        );

        assert.strictEqual(seeds.size, 0);
    });

    test('walkCrossBundleStatements seeds only the linked reference matching the emitted specifier', function () {
        const seeds = walkContent(
            'import { remote } from "package-b/remote.js";\nconsole.log(remote);',
            new Set([ 'index.ts::remote' ]),
            {
                indexed: indexedBundleWithFiles([ 'wrong.js', 'remote.js' ]),
                moduleReferences: [
                    {
                        type: 'external-package',
                        packageName: 'package-b',
                        sourceSpecifier: 'package-b/remote.js',
                        emittedSpecifier: 'package-b/remote.js'
                    },
                    {
                        type: 'linked-code',
                        packageName: 'package-b',
                        sourceSpecifier: './wrong.js',
                        emittedSpecifier: 'package-b/wrong.js',
                        targetFilePath: 'wrong.js'
                    },
                    {
                        type: 'linked-code',
                        packageName: 'package-b',
                        sourceSpecifier: './remote.js',
                        emittedSpecifier: 'package-b/remote.js',
                        targetFilePath: 'remote.js'
                    }
                ]
            }
        );

        assert.deepStrictEqual(new Set(seeds.get('package-b')), new Set([ 'remote.js::remote' ]));
    });
});
