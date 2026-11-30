import assert from 'node:assert';
import { suite, test } from 'mocha';
import { content, rootWithDeclaration, rootWithSource } from '../test-libraries/package-surface-fixtures.ts';
import { bindFixtureRoots } from '../test-libraries/bundle-fixtures.ts';
import type { BundleLike } from './package-shape.ts';
import {
    indexPublicModules,
    type PublicModuleIndex
} from './package-surface-index.ts';

const executablesOnlyExplicitBundle: BundleLike = {
    name: 'package-a',
    roots: { commandLineInterface: rootWithSource('/source/cli.js', 'cli.js') },
    contents: [],
    surface: {
        mode: 'explicit',
        packageInterface: { executables: [ { root: 'commandLineInterface', name: 'package-a' } ] as const }
    }
};

function assertImplicitDuplicateMappings(index: PublicModuleIndex): void {
    assert.strictEqual(index.specifierByInputFilePath.get('/source/index.js'), 'package-a');
    assert.strictEqual(index.specifierByInputFilePath.get('/source/index.d.ts'), 'package-a');
    assert.strictEqual(index.specifierByInputFilePath.get('/source/helper.d.ts'), 'package-a/helper.js');
    assert.strictEqual(index.specifierByInputFilePath.get('/source/helper-copy.js'), 'package-a/helper.js');
    assert.strictEqual(index.specifierByInputFilePath.get('/source/helper-second.js'), 'package-a/helper.js');
    assert.strictEqual(index.specifierByInputFilePath.get('/source/feature.js'), 'package-a/feature.js');
    assert.strictEqual(index.inputFilePathBySpecifier.get('package-a'), '/source/index.js');
    assert.strictEqual(index.inputFilePathBySpecifier.get('package-a/helper.js'), '/source/helper.js');
    assert.strictEqual(index.inputFilePathBySpecifier.get('package-a/feature.js'), '/source/feature.js');
    assert.strictEqual(index.inputFilePathBySpecifier.has('package-a/index.js'), false);
}

suite('package-surface-index', function () {
    test('file-only packages index their file subpaths', function () {
        const bundle = {
            name: 'configs',
            roots: {},
            surface: { mode: 'files' } as const,
            contents: [ content('/source/base.json', 'presets/base.json') ]
        };
        assert.deepStrictEqual(indexPublicModules(bindFixtureRoots(bundle)), {
            inputFilePathBySpecifier: new Map([ [ 'configs/presets/base.json', '/source/base.json' ] ]),
            specifierByInputFilePath: new Map([ [ '/source/base.json', 'configs/presets/base.json' ] ])
        });
    });

    suite('public module index', function () {
        test('indexPublicModules prefers the shortest explicit specifier and keeps declaration aliases', function () {
            const index = indexPublicModules(bindFixtureRoots({
                name: 'package-a',
                roots: {
                    main: rootWithDeclaration('/source/index.js', 'index.js', '/source/index.d.ts', 'index.d.ts'),
                    feature: rootWithSource('/source/feature.js', 'feature.js')
                },
                contents: [],
                surface: {
                    mode: 'explicit',
                    packageInterface: {
                        modules: [
                            { root: 'main', export: './long-entry' },
                            { root: 'main', export: '.' },
                            { root: 'feature', export: './feature' }
                        ]
                    }
                }
            }));

            assert.strictEqual(index.specifierByInputFilePath.get('/source/index.js'), 'package-a');
            assert.strictEqual(index.specifierByInputFilePath.get('/source/index.d.ts'), 'package-a');
            assert.strictEqual(index.specifierByInputFilePath.get('/source/feature.js'), 'package-a/feature');
            assert.strictEqual(index.inputFilePathBySpecifier.get('package-a'), '/source/index.js');
            assert.strictEqual(index.inputFilePathBySpecifier.get('package-a/feature'), '/source/feature.js');
        });

        test('indexPublicModules returns empty maps for explicit surfaces without modules', function () {
            const index = indexPublicModules(bindFixtureRoots(executablesOnlyExplicitBundle));

            assert.partialDeepStrictEqual(index, {
                inputFilePathBySpecifier: new Map(),
                specifierByInputFilePath: new Map()
            });
        });

        test('indexPublicModules keeps implicit root mappings ahead of duplicate content mappings', function () {
            const index = indexPublicModules(bindFixtureRoots({
                name: 'package-a',
                roots: {
                    main: rootWithDeclaration('/source/index.js', 'index.js', '/source/index.d.ts', 'index.d.ts'),
                    helper: rootWithDeclaration('/source/helper.js', 'helper.js', '/source/helper.d.ts', 'helper.d.ts')
                },
                contents: [
                    content('/source/helper-copy.js', 'helper.js'),
                    content('/source/helper-second.js', 'helper.js'),
                    content('/source/feature.js', 'feature.js')
                ],
                surface: { mode: 'implicit', defaultModuleRoot: 'main' }
            }));

            assertImplicitDuplicateMappings(index);
        });

        test('indexPublicModules maps declaration companions to their JavaScript package specifier', function () {
            const index = indexPublicModules(bindFixtureRoots({
                name: 'package-a',
                roots: { main: rootWithSource('/source/index.js', 'index.js') },
                contents: [
                    content('/source/feature.d.ts', 'feature.d.ts'),
                    content('/source/feature.js', 'feature.js'),
                    content('/source/types.d.ts', 'types.d.ts')
                ],
                surface: { mode: 'implicit', defaultModuleRoot: 'main' }
            }));

            assert.strictEqual(index.specifierByInputFilePath.get('/source/feature.d.ts'), 'package-a/feature.js');
            assert.strictEqual(index.specifierByInputFilePath.get('/source/types.d.ts'), 'package-a/types.d.ts');
            assert.strictEqual(index.inputFilePathBySpecifier.get('package-a/feature.js'), '/source/feature.js');
        });

        for (const [ first, second ] of [ [ 'mjs', 'js' ], [ 'js', 'mjs' ], [ 'cjs', 'js' ] ] as const) {
            test(`keeps the first declaration companion when ${first} precedes ${second}`, function () {
                const index = indexPublicModules(bindFixtureRoots({
                    name: 'package-a',
                    roots: { main: rootWithSource('/source/index.js', 'index.js') },
                    contents: [
                        content('/source/feature.d.ts', 'feature.d.ts'),
                        content(`/source/feature.${first}`, `feature.${first}`),
                        content(`/source/feature.${second}`, `feature.${second}`)
                    ],
                    surface: { mode: 'implicit', defaultModuleRoot: 'main' }
                }));

                assert.strictEqual(
                    index.specifierByInputFilePath.get('/source/feature.d.ts'),
                    `package-a/feature.${first}`
                );
            });
        }

        test('indexPublicModules keeps the first same-length explicit specifier', function () {
            const index = indexPublicModules(bindFixtureRoots({
                name: 'package-a',
                roots: { feature: rootWithSource('/source/feature.js', 'feature.js') },
                contents: [],
                surface: {
                    mode: 'explicit',
                    packageInterface: {
                        modules: [
                            { root: 'feature', export: './aa' },
                            { root: 'feature', export: './bb' }
                        ]
                    }
                }
            }));

            assert.strictEqual(index.specifierByInputFilePath.get('/source/feature.js'), 'package-a/aa');
        });

        test('indexPublicModules keeps the first implicit specifier even when a later duplicate source path is shorter', function () {
            const index = indexPublicModules(bindFixtureRoots({
                name: 'package-a',
                roots: { main: rootWithSource('/source/index.js', 'index.js') },
                contents: [ content('/source/feature.js', 'feature-long.js'), content('/source/feature.js', 'f.js') ],
                surface: { mode: 'implicit', defaultModuleRoot: 'main' }
            }));

            assert.strictEqual(index.specifierByInputFilePath.get('/source/feature.js'), 'package-a/feature-long.js');
        });
    });
});
