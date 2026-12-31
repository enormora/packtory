import assert from 'node:assert';
import { suite, test } from 'mocha';
import type { ImportedExpressionOrigin } from '../evaluation/abstract-value.ts';
import { registerModuleResolver } from '../evaluation/package-resolution.ts';
import { resolveProjectModule } from '../../test-libraries/project-module-resolver.ts';
import { createProject } from '../../test-libraries/typescript-project.ts';
import { exportPurityForOrigin } from './external-purity-summary.ts';
import type { ExportPurity } from './object-export-purity.ts';

type TestFile = {
    readonly filePath: string;
    readonly content: string;
};

function purityFor(path: ImportedExpressionOrigin['path'], files: readonly TestFile[]): ExportPurity {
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
    return exportPurityForOrigin(
        { from: 'schema-lib', path },
        project.getSourceFileOrThrow('/project/source/index.ts')
    );
}

function localExportFiles(): readonly TestFile[] {
    return [ {
        filePath: '/project/node_modules/schema-lib/index.js',
        content: [
            '/* @__NO_SIDE_EFFECTS__ */ function _enum(values) { return compute(values); }',
            'function recording() { record(); return {}; }',
            'function reassigned() { return {}; }',
            'reassigned = replacement;',
            'const builder = () => ({ extend() { return {}; } });',
            'const shared = { object() { return {}; } };',
            'export { _enum as enum, recording, reassigned, builder, shared as z };'
        ]
            .join('\n')
    } ];
}

suite('external purity summary local export specifiers', function () {
    test('summarizes an aliased function declaration under its exported name only', function () {
        assert.strictEqual(purityFor([ 'enum' ], localExportFiles()), 'pure-callable');
        assert.strictEqual(purityFor([ '_enum' ], localExportFiles()), 'unknown');
    });

    test('keeps exported functions with impure bodies or reassigned bindings unknown', function () {
        assert.strictEqual(purityFor([ 'recording' ], localExportFiles()), 'unknown');
        assert.strictEqual(purityFor([ 'reassigned' ], localExportFiles()), 'unknown');
    });

    test('summarizes exported const builders, their call results and aliased objects', function () {
        assert.strictEqual(purityFor([ 'builder' ], localExportFiles()), 'pure-callable');
        assert.strictEqual(
            purityFor([ 'builder', { type: 'call-result' }, 'extend' ], localExportFiles()),
            'pure-callable'
        );
        assert.strictEqual(purityFor([ 'z', 'object' ], localExportFiles()), 'pure-callable');
        assert.strictEqual(purityFor([ 'shared' ], localExportFiles()), 'unknown');
    });

    test('keeps a named re-export to its own entry when the source module exports several names', function () {
        const files = [
            {
                filePath: '/project/node_modules/schema-lib/index.js',
                content: 'export { _build as build, _record as record } from "./core.js";'
            },
            {
                filePath: '/project/node_modules/schema-lib/core.js',
                content: [
                    'function _build() { return {}; }',
                    'function _record() { record(); return {}; }',
                    'export { _build, _record };'
                ]
                    .join('\n')
            }
        ];

        assert.strictEqual(purityFor([ 'build' ], files), 'pure-callable');
        assert.strictEqual(purityFor([ 'record' ], files), 'unknown');
    });

    test('leaves a local export specifier of an imported binding unknown', function () {
        const files = [
            {
                filePath: '/project/node_modules/schema-lib/index.js',
                content: 'import { build } from "./inner.js";\nexport { build as renamed };'
            },
            { filePath: '/project/node_modules/schema-lib/inner.js', content: 'export const build = () => ({});' }
        ];

        assert.strictEqual(purityFor([ 'renamed' ], files), 'unknown');
    });

    test('exportPurityForOrigin reads a side-effect annotation only from a function header', function () {
        const files = [ {
            filePath: '/project/node_modules/schema-lib/index.js',
            content: [
                'export /* @__NO_SIDE_EFFECTS__ */ function annotatedAfterExport() { return compute(); }',
                'export function annotatedInBody() { /* @__NO_SIDE_EFFECTS__ */ return compute(); }',
                'export function nested() { const inner = /* @__NO_SIDE_EFFECTS__ */ () => compute(); return inner(); }'
            ]
                .join('\n')
        } ];

        assert.strictEqual(purityFor([ 'annotatedAfterExport' ], files), 'pure-callable');
        assert.strictEqual(purityFor([ 'annotatedInBody' ], files), 'unknown');
        assert.strictEqual(purityFor([ 'nested' ], files), 'unknown');
    });
});
