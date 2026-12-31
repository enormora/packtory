import assert from 'node:assert';
import { suite, test } from 'mocha';
import type { ExternalDependency } from '../../../source/dependency-scanner/external-dependencies.ts';
import type { LinkedBundle } from '../../../source/linker/linked-bundle.ts';
import { bundleResource, externalDependency, linkedBundle } from '../../../source/test-libraries/bundle-fixtures.ts';
import { assertDefined } from '../../../source/test-libraries/deep-subset-assertion.ts';
import { createTestEliminator } from '../../../source/test-libraries/eliminator-fixtures.ts';
import {
    collectTargetPaths,
    inputWithoutTransformations,
    inputs
} from '../../../source/test-libraries/eliminator-test-support.ts';

function mapKeys(map: ReadonlyMap<string, unknown> | undefined): readonly string[] {
    assertDefined(map);
    return Array.from(map.keys());
}

function dependencyMap(...names: readonly string[]): ReadonlyMap<string, ExternalDependency> {
    return new Map(names.map(function (name) {
        return [ name, externalDependency(name) ];
    }));
}

function subpathDependency(name: string, specifier: string): ReadonlyMap<string, ExternalDependency> {
    return new Map([ [ name, {
        name,
        references: [ { targetFilePath: 'index.js', sourceSpecifier: specifier, emittedSpecifier: specifier } ]
    } ] ]);
}

function substitutedInputPaths(...names: readonly string[]): ReadonlyMap<string, ReadonlySet<string>> {
    return new Map(names.map(function (name) {
        return [ name, new Set([ `/${name}/index.js` ]) ];
    }));
}

function oneFileBundle(
    content: string,
    metadata: Pick<
        LinkedBundle,
        'externalDependencies' | 'linkedBundleDependencies' | 'substitutedInputFilePathsByPackageName'
    >,
    isSubstituted: boolean
): LinkedBundle {
    return linkedBundle({
        name: 'a',
        contents: [ {
            ...bundleResource('/source/index.js', { content, targetFilePath: 'index.js' }),
            isSubstituted
        } ],
        ...metadata
    });
}

function externalIndexBundle(content: string, dependencies: ReadonlyMap<string, ExternalDependency>): LinkedBundle {
    return oneFileBundle(
        content,
        {
            externalDependencies: dependencies,
            linkedBundleDependencies: new Map(),
            substitutedInputFilePathsByPackageName: new Map()
        },
        false
    );
}

function linkedIndexBundle(content: string): LinkedBundle {
    return oneFileBundle(
        content,
        {
            externalDependencies: new Map(),
            linkedBundleDependencies: dependencyMap('package-b'),
            substitutedInputFilePathsByPackageName: substitutedInputPaths('package-b')
        },
        true
    );
}

function transformedResource(
    inputFilePath: string,
    content: string,
    targetFilePath: string,
    directDependencies: ReadonlySet<string>
): LinkedBundle['contents'][number] {
    return {
        ...bundleResource(inputFilePath, { content, directDependencies, targetFilePath }),
        isSubstituted: false
    };
}

suite('eliminator dependency metadata', function () {
    suite('package metadata', function () {
        test('eliminate preserves roots while recomputing dependency metadata from transformed code', async function () {
            const eliminator = createTestEliminator();
            const input = linkedBundle({
                name: 'a',
                contents: [ {
                    ...bundleResource('/source/index.js', {
                        content: [
                            'import { live } from "dep";',
                            'function dead() { return import("stale"); }',
                            'export const api = live;'
                        ]
                            .join('\n'),
                        targetFilePath: 'index.js'
                    }),
                    isSubstituted: false
                } ],
                externalDependencies: dependencyMap('dep', 'stale'),
                linkedBundleDependencies: dependencyMap('bundle')
            });
            const [ analyzed ] = await eliminator.eliminate(inputs(input));
            assertDefined(analyzed);
            assert.strictEqual(analyzed.rootLayout, input.rootLayout);
            assert.deepStrictEqual(mapKeys(analyzed.externalDependencies), [ 'dep' ]);
            assert.deepStrictEqual(mapKeys(analyzed.linkedBundleDependencies), []);
        });

        test('eliminate keeps runtime dependency metadata for all-dead imports that become bare imports', async function () {
            const eliminator = createTestEliminator();
            const input = externalIndexBundle('import dep from "dep";\n', dependencyMap('dep'));
            const [ analyzed ] = await eliminator.eliminate(inputs(input));
            assert.deepStrictEqual(mapKeys(analyzed?.externalDependencies), [ 'dep' ]);
            assert.strictEqual(analyzed?.contents[0]?.fileDescription.content, 'import "dep";\n');
        });

        test('eliminate removes type-only dependency metadata when the stale import is removed', async function () {
            const eliminator = createTestEliminator();
            const input = linkedBundle({
                name: 'a',
                contents: [ {
                    ...bundleResource('/source/index.ts', {
                        content: 'import type { Dead } from "types-dep";\nexport const api = 1;\n',
                        targetFilePath: 'index.ts'
                    }),
                    isSubstituted: false
                } ],
                externalDependencies: new Map([ [
                    'types-dep',
                    externalDependency('types-dep', [ '/source/index.ts' ])
                ] ])
            });
            const [ analyzed ] = await eliminator.eliminate(inputs(input));
            assert.deepStrictEqual(mapKeys(analyzed?.externalDependencies), []);
        });

        test('eliminate keeps import.meta.resolve dependency metadata when the call survives', async function () {
            const eliminator = createTestEliminator();
            const input = externalIndexBundle(
                'export const api = import.meta.resolve( "dep" );\n',
                dependencyMap('dep')
            );
            const [ analyzed ] = await eliminator.eliminate(inputs(input));
            assert.deepStrictEqual(mapKeys(analyzed?.externalDependencies), [ 'dep' ]);
        });

        test('eliminate records scoped package metadata by package root', async function () {
            const eliminator = createTestEliminator();
            const input = externalIndexBundle(
                'import { api } from "@scope/package/subpath";\nexport const value = api;\n',
                subpathDependency('@scope/package', '@scope/package/subpath')
            );
            const [ analyzed ] = await eliminator.eliminate(inputs(input));
            assert.deepStrictEqual(mapKeys(analyzed?.externalDependencies), [ '@scope/package' ]);
        });

        test('eliminate records unscoped subpath metadata by package root', async function () {
            const eliminator = createTestEliminator();
            const input = externalIndexBundle(
                'import { api } from "dep/subpath";\nexport const value = api;\n',
                subpathDependency('dep', 'dep/subpath')
            );
            const [ analyzed ] = await eliminator.eliminate(inputs(input));
            assert.deepStrictEqual(mapKeys(analyzed?.externalDependencies), [ 'dep' ]);
        });

        test('eliminate rejects invalid scoped package specifiers in transformed code', async function () {
            const eliminator = createTestEliminator();
            const input = externalIndexBundle(
                'import { api } from "@scope";\nexport const value = api;\n',
                dependencyMap('@scope')
            );
            const [ analyzed ] = await eliminator.eliminate(inputs(input));
            assert.deepStrictEqual(mapKeys(analyzed?.externalDependencies), []);
        });

        test('eliminate does not borrow package metadata from another source file', async function () {
            const eliminator = createTestEliminator();
            const input = linkedBundle({
                name: 'a',
                contents: [
                    transformedResource('/source/index.js', 'export const api = 1;\n', 'index.js', new Set<string>()),
                    transformedResource(
                        '/source/other.js',
                        'import { api } from "dep";\nexport const other = api;\n',
                        'other.js',
                        new Set<string>()
                    )
                ],
                externalDependencies: new Map([ [ 'dep', externalDependency('dep', [ '/source/index.js' ]) ] ])
            });
            const [ analyzed ] = await eliminator.eliminate(inputs(input));
            assert.deepStrictEqual(mapKeys(analyzed?.externalDependencies), []);
        });
    });

    suite('local dependency metadata', function () {
        test('eliminate removes stale local direct dependencies from transformed resources', async function () {
            const eliminator = createTestEliminator();
            const input = linkedBundle({
                name: 'a',
                contents: [
                    transformedResource(
                        '/source/index.js',
                        'function dead() { return import("./dead.js"); }\nexport const api = 1;\n',
                        'index.js',
                        new Set([ '/source/dead.js' ])
                    ),
                    transformedResource('/source/dead.js', 'export const dead = 1;\n', 'dead.js', new Set<string>())
                ]
            });
            const [ analyzed ] = await eliminator.eliminate(inputs(input));
            assert.deepStrictEqual(analyzed?.contents[0]?.directDependencies, new Set<string>());
            assert.deepStrictEqual(collectTargetPaths(analyzed), [ 'index.js' ]);
        });

        test('eliminate keeps surviving local direct dependencies from transformed resources', async function () {
            const eliminator = createTestEliminator();
            const input = linkedBundle({
                name: 'a',
                contents: [
                    transformedResource(
                        '/source/index.js',
                        'import { live } from "./live.js";\nexport const api = live;\n',
                        'index.js',
                        new Set([ 'live.js' ])
                    ),
                    transformedResource(
                        '/source/live.js',
                        'console.log("live");\nexport const live = 1;\n',
                        'live.js',
                        new Set<string>()
                    )
                ]
            });
            const [ analyzed ] = await eliminator.eliminate(inputs(input));
            assert.deepStrictEqual(analyzed?.contents[0]?.directDependencies, new Set([ 'live.js' ]));
        });

        test('eliminate does not treat package imports as local direct dependencies', async function () {
            const eliminator = createTestEliminator();
            const input = linkedBundle({
                name: 'a',
                contents: [
                    transformedResource(
                        '/source/index.js',
                        'import "dep";\nexport const api = 1;\n',
                        'index.js',
                        new Set([ 'dep' ])
                    )
                ],
                externalDependencies: dependencyMap('dep')
            });
            const [ analyzed ] = await eliminator.eliminate(inputs(input));
            assert.deepStrictEqual(analyzed?.contents[0]?.directDependencies, new Set<string>());
        });

        test('eliminate does not borrow local direct dependencies from another source file', async function () {
            const eliminator = createTestEliminator();
            const input = linkedBundle({
                name: 'a',
                contents: [
                    transformedResource(
                        '/source/index.js',
                        'export const api = 1;\n',
                        'index.js',
                        new Set([ 'dead.js' ])
                    ),
                    transformedResource(
                        '/source/other.js',
                        'import "./dead.js";\nexport const other = 1;\n',
                        'other.js',
                        new Set<string>()
                    )
                ]
            });
            const [ analyzed ] = await eliminator.eliminate(inputs(input));
            assert.deepStrictEqual(analyzed?.contents[0]?.directDependencies, new Set<string>());
        });

        test('eliminate keeps the persisted extensionless local direct dependency target', async function () {
            const eliminator = createTestEliminator();
            const localDependencies = new Set([ 'live.js', 'live.jsx', 'live.ts', 'live.tsx', 'live.json' ]);
            const input = linkedBundle({
                name: 'a',
                contents: [
                    transformedResource(
                        '/source/index.js',
                        'import "./live";\nexport const api = 1;\n',
                        'index.js',
                        localDependencies
                    )
                ]
            });
            const [ analyzed ] = await eliminator.eliminate(inputs(input));
            assert.deepStrictEqual(analyzed?.contents[0]?.directDependencies, new Set([ 'live.js' ]));
        });

        test('eliminate keeps source-map direct dependencies after code transforms', async function () {
            const eliminator = createTestEliminator();
            const input = linkedBundle({
                name: 'a',
                contents: [
                    transformedResource(
                        '/source/index.js',
                        'export const api = 1;\n',
                        'index.js',
                        new Set([ 'index.js.map' ])
                    )
                ]
            });
            const [ analyzed ] = await eliminator.eliminate(inputs(input));
            assert.deepStrictEqual(analyzed?.contents[0]?.directDependencies, new Set([ 'index.js.map' ]));
        });

        test('eliminate recomputes direct dependencies for commonjs modules', async function () {
            const eliminator = createTestEliminator();
            const input = linkedBundle({
                name: 'a',
                contents: [
                    transformedResource(
                        '/source/index.cjs',
                        'exports.api = 1;\n',
                        'index.cjs',
                        new Set([ 'dead.js' ])
                    )
                ]
            });
            const [ analyzed ] = await eliminator.eliminate(inputs(input));
            assert.deepStrictEqual(analyzed?.contents[0]?.directDependencies, new Set<string>());
        });

        test('eliminate keeps commonjs import.meta.resolve dependency metadata', async function () {
            const eliminator = createTestEliminator();
            const input = linkedBundle({
                name: 'a',
                contents: [
                    transformedResource(
                        '/source/index.cjs',
                        'exports.api = import.meta.resolve( "dep" );\n',
                        'index.cjs',
                        new Set<string>()
                    )
                ],
                externalDependencies: new Map([ [ 'dep', externalDependency('dep', [ '/source/index.cjs' ]) ] ])
            });
            const [ analyzed ] = await eliminator.eliminate(inputs(input));
            assert.deepStrictEqual(mapKeys(analyzed?.externalDependencies), [ 'dep' ]);
        });

        test('eliminate keeps non-code direct dependencies unchanged', async function () {
            const eliminator = createTestEliminator();
            const input = linkedBundle({
                name: 'a',
                contents: [
                    transformedResource('/source/LICENSE', 'license', 'LICENSE', new Set([ 'dead.js' ]))
                ]
            });
            const [ analyzed ] = await eliminator.eliminate(inputs(input));
            assert.deepStrictEqual(analyzed?.contents[0]?.directDependencies, new Set([ 'dead.js' ]));
        });
    });

    suite('declaration and sibling metadata', function () {
        test('eliminate does not infer package metadata from non-code files', async function () {
            const eliminator = createTestEliminator();
            const input = linkedBundle({
                name: 'a',
                contents: [ transformedResource('/source/LICENSE', 'license', 'LICENSE', new Set<string>()) ],
                externalDependencies: new Map([ [ 'dep', externalDependency('dep', [ '/source/LICENSE' ]) ] ])
            });
            const [ analyzed ] = await eliminator.eliminate(inputs(input));
            assert.deepStrictEqual(mapKeys(analyzed?.externalDependencies), []);
        });

        test('eliminate preserves declaration-file package metadata from the original scan', async function () {
            const eliminator = createTestEliminator();
            const input = linkedBundle({
                name: 'a',
                contents: [
                    transformedResource('/source/index.d.ts', 'export {};\n', 'index.d.ts', new Set<string>())
                ],
                externalDependencies: new Map([ [
                    '@types/dep',
                    externalDependency('@types/dep', [ '/source/index.d.ts' ])
                ] ])
            });
            const [ analyzed ] = await eliminator.eliminate(inputs(input));
            assert.deepStrictEqual(mapKeys(analyzed?.externalDependencies), [ '@types/dep' ]);
        });

        test('eliminate preserves declaration direct dependencies for js specifier peers', async function () {
            const eliminator = createTestEliminator();
            const input = linkedBundle({
                name: 'a',
                contents: [
                    transformedResource(
                        '/source/index.d.ts',
                        'export type Api = import("./foo.js").Api;\n',
                        'index.d.ts',
                        new Set([ 'foo.d.ts' ])
                    )
                ]
            });
            const [ analyzed ] = await eliminator.eliminate(inputs(input));
            assert.deepStrictEqual(analyzed?.contents[0]?.directDependencies, new Set([ 'foo.d.ts' ]));
        });

        test('eliminate does not keep declaration peers for JavaScript imports', async function () {
            const eliminator = createTestEliminator();
            const input = linkedBundle({
                name: 'a',
                contents: [
                    transformedResource(
                        '/source/index.js',
                        'import "./live.js";\nexport const api = 1;\n',
                        'index.js',
                        new Set([ 'live.js', 'live.d.ts' ])
                    )
                ]
            });
            const [ analyzed ] = await eliminator.eliminate(inputs(input));
            assert.deepStrictEqual(analyzed?.contents[0]?.directDependencies, new Set([ 'live.js' ]));
        });

        test('eliminate uses the final js suffix for declaration peer paths', async function () {
            const eliminator = createTestEliminator();
            const input = linkedBundle({
                name: 'a',
                contents: [
                    transformedResource(
                        '/source/index.d.ts',
                        'export type Api = import("./foo.js/index.js").Api;\n',
                        'index.d.ts',
                        new Set([ 'foo.js/index.d.ts' ])
                    )
                ]
            });
            const [ analyzed ] = await eliminator.eliminate(inputs(input));
            assert.deepStrictEqual(analyzed?.contents[0]?.directDependencies, new Set([ 'foo.js/index.d.ts' ]));
        });

        test('eliminate preserves repeated dependency references from surviving files', async function () {
            const eliminator = createTestEliminator();
            const input = linkedBundle({
                name: 'a',
                contents: [
                    transformedResource(
                        '/source/index.js',
                        'import "./a.js";\nimport "./b.js";\nexport const api = 1;\n',
                        'index.js',
                        new Set([ 'a.js', 'b.js' ])
                    ),
                    transformedResource(
                        '/source/a.js',
                        'import { api } from "dep";\nexport const a = api;\n',
                        'a.js',
                        new Set<string>()
                    ),
                    transformedResource(
                        '/source/b.js',
                        'import { api } from "dep";\nexport const b = api;\n',
                        'b.js',
                        new Set<string>()
                    )
                ],
                externalDependencies: new Map([ [
                    'dep',
                    externalDependency('dep', [ '/source/a.js', '/source/b.js' ])
                ] ])
            });
            const [ analyzed ] = await eliminator.eliminate(inputs(input));
            assertDefined(analyzed);
            assert.deepStrictEqual(analyzed.externalDependencies.get('dep'), {
                name: 'dep',

                references: [
                    { targetFilePath: 'a.js', sourceSpecifier: 'dep', emittedSpecifier: 'dep' },
                    { targetFilePath: 'b.js', sourceSpecifier: 'dep', emittedSpecifier: 'dep' }
                ]
            });
        });

        test('eliminate drops dependency metadata for missing transformed files', async function () {
            const eliminator = createTestEliminator();
            const input = linkedBundle({
                name: 'a',
                externalDependencies: new Map([ [ 'dep', externalDependency('dep', [ '/source/missing.js' ]) ] ])
            });
            const [ analyzed ] = await eliminator.eliminate(inputs(input));
            assert.deepStrictEqual(mapKeys(analyzed?.externalDependencies), []);
        });

        test('eliminate removes stale linked bundle dependency metadata', async function () {
            const eliminator = createTestEliminator();
            const input = linkedIndexBundle(
                'function dead() { return import("package-b"); }\nexport const value = 1;\n'
            );
            const [ analyzed ] = await eliminator.eliminate(inputs(input));
            assert.deepStrictEqual(mapKeys(analyzed?.linkedBundleDependencies), []);
            assert.deepStrictEqual(mapKeys(analyzed?.substitutedInputFilePathsByPackageName), []);
        });

        test('eliminate preserves surviving linked bundle dependency metadata', async function () {
            const eliminator = createTestEliminator();
            const input = linkedIndexBundle('import { api } from "package-b";\nexport const value = api;\n');
            const [ analyzed ] = await eliminator.eliminate(inputs(input));
            assert.deepStrictEqual(mapKeys(analyzed?.linkedBundleDependencies), [ 'package-b' ]);
            assert.deepStrictEqual(mapKeys(analyzed?.substitutedInputFilePathsByPackageName), [ 'package-b' ]);
        });

        test('eliminate keeps dependency metadata when transformations are disabled', async function () {
            const eliminator = createTestEliminator();
            const input = externalIndexBundle(
                'function dead() { return import("dep"); }\nexport const api = 1;\n',
                dependencyMap('dep')
            );
            const [ analyzed ] = await eliminator.eliminate(inputWithoutTransformations(input));
            assert.deepStrictEqual(mapKeys(analyzed?.externalDependencies), [ 'dep' ]);
        });
    });
});
