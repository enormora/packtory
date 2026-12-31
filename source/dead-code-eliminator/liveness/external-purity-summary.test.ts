import assert from 'node:assert';
import { suite, test } from 'mocha';
import type { Project, SourceFile } from 'ts-morph';
import type { ImportedExpressionOrigin } from '../evaluation/abstract-value.ts';
import { registerModuleResolver } from '../evaluation/package-resolution.ts';
import { resolveProjectModule } from '../../test-libraries/project-module-resolver.ts';
import { createProject } from '../../test-libraries/typescript-project.ts';
import {
    exportHasPureObjectReturnForOrigin,
    exportPurityForOrigin
} from './external-purity-summary.ts';
import type { ExportPurity } from './object-export-purity.ts';

type TestFile = {
    readonly filePath: string;
    readonly content: string;
};

function createResolvableProject(files: readonly TestFile[]): Project {
    const project = createProject({
        withFiles: [
            { filePath: '/project/source/index.ts', content: 'import { z } from "schema-lib";\nexport { z };' },
            {
                filePath: '/project/node_modules/schema-lib/package.json',
                content: '{"type":"module","exports":"./index.js"}'
            },
            ...files
        ]
    });
    registerModuleResolver(project, resolveProjectModule);
    return project;
}

function containingSourceFile(files: readonly TestFile[]): SourceFile {
    return createResolvableProject(files).getSourceFileOrThrow('/project/source/index.ts');
}

function purityFor(path: ImportedExpressionOrigin['path'], files: readonly TestFile[]): ExportPurity {
    return exportPurityForOrigin(
        { from: 'schema-lib', path },
        containingSourceFile(files)
    );
}

function reexportFiles(): readonly TestFile[] {
    return [
        {
            filePath: '/project/node_modules/schema-lib/index.js',
            content: [
                'export { z as renamed } from "./inner.js";',
                'export * from "./star.js";',
                'export * as namespace from "./namespace.js";',
                'import * as local from "./local.js";',
                'export { local };'
            ]
                .join('\n')
        },
        {
            filePath: '/project/node_modules/schema-lib/inner.js',
            content: [
                'export const z = { object() { return {}; } };',
                'export const other = { object() { record(); return {}; } };'
            ]
                .join('\n')
        },
        {
            filePath: '/project/node_modules/schema-lib/star.js',
            content: 'export const star = { object() { return {}; } };'
        },
        {
            filePath: '/project/node_modules/schema-lib/namespace.js',
            content: 'export const nested = { object() { return {}; } };'
        },
        {
            filePath: '/project/node_modules/schema-lib/local.js',
            content: 'export const nested = { object() { return {}; } };'
        }
    ];
}

suite('external purity summary', function () {
    test('keeps requested export paths separate within one project', function () {
        const source = containingSourceFile(reexportFiles());
        for (
            const [ path, expected ] of [
                [ [ 'renamed', 'object' ], 'pure-callable' ],
                [ [ 'star' ], 'pure-object' ],
                [ [ 'namespace', 'nested', 'object' ], 'pure-callable' ],
                [ [ 'local', 'nested' ], 'pure-object' ],
                [ [ 'renamed', 'missing' ], 'unknown' ]
            ] as const
        ) {
            assert.strictEqual(
                exportPurityForOrigin({ from: 'schema-lib', path }, source),
                expected
            );
        }
    });

    suite('local exports', function () {
        test('distinguishes arrow expression returns from block bodies', function () {
            const files = [ {
                filePath: '/project/node_modules/schema-lib/index.js',
                content: [
                    'export const expression = () => ({});',
                    'export const block = () => { record(); return {}; };',
                    'export const empty = () => {};'
                ]
                    .join('\n')
            } ];

            assert.strictEqual(purityFor([ 'expression' ], files), 'pure-callable');
            assert.strictEqual(purityFor([ 'block' ], files), 'unknown');
            assert.strictEqual(purityFor([ 'empty' ], files), 'pure-callable');
        });

        test('exportPurityForOrigin summarizes object builder surfaces and returned object methods', function () {
            const files = [ {
                filePath: '/project/node_modules/schema-lib/index.js',
                content: [
                    'export const z = {',
                    '  string() { return {}; },',
                    '  object(shape) { return { extend(extra) { return {}; } }; }',
                    '};'
                ]
                    .join('\n')
            } ];

            assert.strictEqual(purityFor([ 'z' ], files), 'pure-object');
            assert.strictEqual(purityFor([ 'z', 'object', 'extend' ], files), 'unknown');
            assert.strictEqual(purityFor([ 'z', 'string' ], files), 'pure-callable');
            assert.strictEqual(purityFor([ 'z', 'object', { type: 'call-result' }, 'extend' ], files), 'pure-callable');
        });

        test('exportPurityForOrigin summarizes string-named properties and arrow function exports', function () {
            const files = [ {
                filePath: '/project/node_modules/schema-lib/index.js',
                content: [
                    'export const z = { "object": () => ({ extend() { return {}; } }) };',
                    'export const build = () => ({});'
                ]
                    .join('\n')
            } ];

            assert.strictEqual(purityFor([ 'z', 'object' ], files), 'pure-callable');
            assert.strictEqual(purityFor([ 'z', 'object', { type: 'call-result' }, 'extend' ], files), 'pure-callable');
            assert.strictEqual(purityFor([ 'build' ], files), 'pure-callable');
        });

        test('exportPurityForOrigin summarizes object-valued properties and function expression returns', function () {
            const files = [ {
                filePath: '/project/node_modules/schema-lib/index.js',
                content: [
                    'export const z = {',
                    '  nested: {},',
                    '  object: function () { return { extend() { return []; } }; },',
                    '  empty() {}',
                    '};'
                ]
                    .join('\n')
            } ];

            assert.strictEqual(purityFor([ 'z', 'nested' ], files), 'pure-object');
            assert.strictEqual(purityFor([ 'z', 'object' ], files), 'pure-callable');
            assert.strictEqual(purityFor([ 'z', 'object', { type: 'call-result' }, 'extend' ], files), 'pure-callable');
            assert.strictEqual(purityFor([ 'z', 'empty' ], files), 'pure-callable');
        });

        test('exportPurityForOrigin summarizes function declarations and annotations', function () {
            const files = [ {
                filePath: '/project/node_modules/schema-lib/index.js',
                content: [
                    'export function literal() { return true; }',
                    'export function text() { return "ok"; }',
                    'export function count() { return 1; }',
                    'export function disabled() { return false; }',
                    'export function absent() { return null; }',
                    'export function declared();',
                    'export function empty() {}',
                    'export function computed() { return compute(); }',
                    '/* @__NO_SIDE_EFFECTS__ */ export function annotated() { return compute(); }'
                ]
                    .join('\n')
            } ];

            assert.strictEqual(purityFor([ 'literal' ], files), 'pure-callable');
            assert.strictEqual(purityFor([ 'text' ], files), 'pure-callable');
            assert.strictEqual(purityFor([ 'count' ], files), 'pure-callable');
            assert.strictEqual(purityFor([ 'disabled' ], files), 'pure-callable');
            assert.strictEqual(purityFor([ 'absent' ], files), 'pure-callable');
            assert.strictEqual(purityFor([ 'declared' ], files), 'unknown');
            assert.strictEqual(purityFor([ 'empty' ], files), 'pure-callable');
            assert.strictEqual(purityFor([ 'computed' ], files), 'unknown');
            assert.strictEqual(purityFor([ 'annotated' ], files), 'pure-callable');
        });
    });

    suite('re-exports', function () {
        test('summarizes multiple named and local namespace re-exports', function () {
            const files = [
                {
                    filePath: '/project/node_modules/schema-lib/index.js',
                    content: [
                        'export { first, second } from "./builders.js";',
                        'import * as builders from "./builders.js";',
                        'import * as other from "./builders.js";',
                        'import { first as local } from "./builders.js";',
                        'export { builders, builders as alias, other, local };'
                    ]
                        .join('\n')
                },
                {
                    filePath: '/project/node_modules/schema-lib/builders.js',
                    content: [
                        'export function first() { return {}; }',
                        'export function second() { return []; }',
                        'export default function () { return {}; }'
                    ]
                        .join('\n')
                }
            ];

            assert.strictEqual(purityFor([ 'first' ], files), 'pure-callable');
            assert.strictEqual(purityFor([ 'second' ], files), 'pure-callable');
            assert.strictEqual(purityFor([ 'builders', 'first' ], files), 'pure-callable');
            assert.strictEqual(purityFor([ 'alias', 'second' ], files), 'pure-callable');
            assert.strictEqual(purityFor([ 'other', 'first' ], files), 'pure-callable');
            assert.strictEqual(purityFor([ 'local' ], files), 'unknown');
            assert.strictEqual(purityFor([ 'builders', 'default' ], files), 'unknown');
        });

        test('exportPurityForOrigin follows named and star re-exports', function () {
            const files = reexportFiles();

            assert.strictEqual(purityFor([ 'renamed' ], files), 'pure-object');
            assert.strictEqual(purityFor([ '' ], files), 'unknown');
            assert.strictEqual(purityFor([ 'renamed', 'object' ], files), 'pure-callable');
            assert.strictEqual(purityFor([ 'renamed', 'her' ], files), 'unknown');
            assert.strictEqual(purityFor([ 'renamed', 'star' ], files), 'unknown');
            assert.strictEqual(purityFor([ 'star' ], files), 'pure-object');
            assert.strictEqual(purityFor([ 'star', 'object' ], files), 'pure-callable');
        });

        test('exportPurityForOrigin follows namespace and local namespace re-exports', function () {
            const files = reexportFiles();
            const namespace = { from: 'schema-lib', path: [] };
            const source = containingSourceFile(files);

            assert.strictEqual(purityFor([], files), 'unknown');
            assert.strictEqual(exportHasPureObjectReturnForOrigin(namespace, source), false);
            assert.strictEqual(purityFor([ 'namespace' ], files), 'module-namespace');
            assert.strictEqual(purityFor([ 'namespace', 'nested', 'object' ], files), 'pure-callable');
            assert.strictEqual(purityFor([ 'local' ], files), 'module-namespace');
            assert.strictEqual(purityFor([ 'local', 'nested', 'object' ], files), 'pure-callable');
        });

        test('exportPurityForOrigin keeps unsupported exports unknown', function () {
            const files = [ {
                filePath: '/project/node_modules/schema-lib/index.js',
                content: [
                    'export const z = { value: 1, ...extra };',
                    'export const count = 1;',
                    'export let missingInitializer;'
                ]
                    .join('\n')
            } ];

            assert.strictEqual(purityFor([ 'z', 'value' ], files), 'unknown');
            assert.strictEqual(purityFor([ 'z', 'anything' ], files), 'unknown');
            assert.strictEqual(purityFor([ 'count' ], files), 'unknown');
            assert.strictEqual(purityFor([ 'missingInitializer' ], files), 'unknown');
            assert.strictEqual(purityFor([ 'S' ], files), 'unknown');
            assert.strictEqual(purityFor([ 'missing' ], files), 'unknown');
        });

        test('exportPurityForOrigin keeps missing re-exports unknown', function () {
            const files = [ {
                filePath: '/project/node_modules/schema-lib/index.js',
                content: [
                    'export { z } from "./missing.js";',
                    'import * as local from "./also-missing.js";',
                    'export { local };'
                ]
                    .join('\n')
            } ];

            assert.strictEqual(purityFor([ 'z' ], files), 'unknown');
            assert.strictEqual(purityFor([ 'local', 'z' ], files), 'unknown');
        });

        test('exportPurityForOrigin records missing named module re-exports as unknown', function () {
            const files = [
                {
                    filePath: '/project/node_modules/schema-lib/index.js',
                    content: 'export { missing as visible } from "./inner.js";'
                },
                {
                    filePath: '/project/node_modules/schema-lib/inner.js',
                    content: 'export const z = { object() { return {}; } };'
                }
            ];

            assert.strictEqual(purityFor([ 'visible' ], files), 'unknown');
        });
    });

    suite('fallbacks and cache', function () {
        test('exportPurityForOrigin returns unknown when the package cannot be resolved', function () {
            const containing = containingSourceFile([]);

            assert.strictEqual(
                exportPurityForOrigin({ from: 'missing-lib', path: [ 'z' ] }, containing),
                'unknown'
            );
            assert.strictEqual(
                exportHasPureObjectReturnForOrigin(
                    { from: 'missing-lib', path: [ 'z' ] },
                    containing
                ),
                false
            );
        });

        test('exportPurityForOrigin reuses the cached source-file summary', function () {
            const project = createResolvableProject([ {
                filePath: '/project/node_modules/schema-lib/index.js',
                content: 'export const z = { object() { return {}; } };'
            } ]);
            const containing = project.getSourceFileOrThrow('/project/source/index.ts');
            const implementation = project.getSourceFileOrThrow('/project/node_modules/schema-lib/index.js');

            assert.strictEqual(
                exportPurityForOrigin(
                    { from: 'schema-lib', path: [ 'z', 'object' ] },
                    containing
                ),
                'pure-callable'
            );
            implementation.replaceWithText('export const z = { object() { return compute(); } };');
            assert.strictEqual(
                exportPurityForOrigin(
                    { from: 'schema-lib', path: [ 'z', 'object' ] },
                    containing
                ),
                'pure-callable'
            );
        });
    });

    suite('runtime source loading and export shapes', function () {
        test('handles named imports without treating them as namespace imports', function () {
            assert.strictEqual(
                purityFor(
                    [ 'build' ],
                    [
                        {
                            filePath: '/project/node_modules/schema-lib/index.js',
                            content: 'import { value } from "./other.js"; export function build() { return {}; }'
                        },
                        { filePath: '/project/node_modules/schema-lib/other.js', content: 'export const value = 1;' }
                    ]
                ),
                'pure-callable'
            );
        });

        test('ignores anonymous default declarations while preserving named builder exports', function () {
            assert.strictEqual(
                purityFor(
                    [ 'build' ],
                    [ {
                        filePath: '/project/node_modules/schema-lib/index.js',
                        content: 'export default function () { return {}; } export function build() { return {}; }'
                    } ]
                ),
                'pure-callable'
            );
        });
    });
});
