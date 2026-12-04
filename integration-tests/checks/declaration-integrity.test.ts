import assert from 'node:assert';
import { suite, test } from 'mocha';
import { RealFileSystemHost } from '@ts-morph/common';
import { Project } from 'ts-morph';
import {
    createDeclarationIntegritySummarizer,
    type DeclarationMode
} from '../../source/checks/rules/type-script-declaration-integrity.ts';
import {
    createDeclarationProjectFactory,
    createJavaScriptProjectFactory,
    type DeclarationProjectDependencies
} from '../../source/checks/rules/type-script-declaration-project.ts';
import { createFileSystemAdapters } from '../../source/dependency-scanner/typescript-file-host.ts';
import { checkPublishedPackage as publishedPackage } from '../../source/test-libraries/check-fixtures.ts';
import { manifest } from './published-package-fixtures.ts';

const fileSystemAdapters = createFileSystemAdapters({ fileSystemHost: new RealFileSystemHost() });
const projectDependencies: DeclarationProjectDependencies = {
    createProject(options) {
        return new Project(options);
    },
    fileSystemHost: fileSystemAdapters.fileSystemHostWithoutFilter,
    packageResolutionBaseFolder: process.cwd()
};
const summarizeDeclarationIntegrity = createDeclarationIntegritySummarizer({
    createDeclarationProjects: createDeclarationProjectFactory(projectDependencies)
});

function checkDeclarations(
    packageName: string,
    manifestFields: Readonly<Record<string, unknown>>,
    files: Readonly<Record<string, string>>,
    declarationMode: DeclarationMode
): readonly string[] {
    const packageUnderCheck = publishedPackage(packageName, manifest(packageName, manifestFields), {
        'index.js': 'export const value = 1;\n',
        ...files
    });
    return summarizeDeclarationIntegrity(
        packageName,
        packageUnderCheck,
        declarationMode,
        new Map([ [ packageName, packageUnderCheck ] ])
    );
}

suite('JavaScript integrity against the real TypeScript compiler', function () {
    test('checks JavaScript bodies and private JavaScript files independently of declarations', function () {
        const name = 'broken-runtime';
        const packed = publishedPackage(name, manifest(name, { types: './index.d.ts' }), {
            'index.d.ts': 'export declare function build(): unknown;',
            'index.js': 'export function build() { return missingBinding(); }',
            'private.mjs': 'export function read() { return missingValue; }'
        });
        const packages = new Map([ [ name, packed ] ]);
        const summarizeJavaScript = createDeclarationIntegritySummarizer({
            createDeclarationProjects: createJavaScriptProjectFactory(projectDependencies)
        });

        assert.deepStrictEqual(summarizeDeclarationIntegrity(name, packed, 'all', packages), []);
        assert.deepStrictEqual(summarizeJavaScript(name, packed, 'javascript', packages), [
            'Package "broken-runtime" failed TypeScript integrity in JavaScript: index.js:1 TS2304: ' +
            "Cannot find name 'missingBinding'.",
            'Package "broken-runtime" failed TypeScript integrity in JavaScript: private.mjs:1 TS2304: ' +
            "Cannot find name 'missingValue'."
        ]);
    });
});

suite('declaration integrity against the real TypeScript compiler', function () {
    test('reports a missing export of a checked declaration for both compiler modes', function () {
        const issues = checkDeclarations(
            'missing-export',
            { types: './index.d.ts' },
            {
                'index.d.ts': 'import { Missing } from "./internal.js";\nexport declare const value: Missing;\n',
                'internal.d.ts': 'export declare const present: string;\n'
            },
            'all'
        );

        assert.deepStrictEqual(issues, [
            'Package "missing-export" failed TypeScript integrity in node16-esm: index.d.ts:1 TS2305: ' +
            "Module '\"./internal.js\"' has no exported member 'Missing'.",
            'Package "missing-export" failed TypeScript integrity in bundler: index.d.ts:1 TS2305: ' +
            "Module '\"./internal.js\"' has no exported member 'Missing'."
        ]);
    });

    test('checks declarations no export reaches in the "all" mode', function () {
        const issues = checkDeclarations(
            'private-declaration',
            { exports: { '.': { types: './index.d.ts', import: './index.js' } } },
            {
                'index.d.ts': 'export declare const value: number;\n',
                'private.d.ts': 'import { Missing } from "./internal.js";\nexport declare const value: Missing;\n',
                'internal.d.ts': 'export declare const present: string;\n'
            },
            'all'
        );

        assert.deepStrictEqual(issues, [
            'Package "private-declaration" failed TypeScript integrity in node16-esm: private.d.ts:1 TS2305: ' +
            "Module '\"./internal.js\"' has no exported member 'Missing'.",
            'Package "private-declaration" failed TypeScript integrity in bundler: private.d.ts:1 TS2305: ' +
            "Module '\"./internal.js\"' has no exported member 'Missing'."
        ]);
    });

    test('ignores declarations no export reaches in the "exports-graph" mode', function () {
        const issues = checkDeclarations(
            'private-declaration',
            { exports: { '.': { types: './index.d.ts', import: './index.js' } } },
            {
                'index.d.ts': 'export declare const value: number;\n',
                'private.d.ts': 'import { Missing } from "./internal.js";\nexport declare const value: Missing;\n',
                'internal.d.ts': 'export declare const present: string;\n'
            },
            'exports-graph'
        );

        assert.deepStrictEqual(issues, []);
    });

    test('follows declaration imports through known JavaScript extensions', function () {
        const issues = checkDeclarations(
            'known-extensions',
            { exports: { '.': { types: './index.d.ts', import: './index.js' } } },
            {
                'index.d.ts': [
                    'import { E } from "./esm.mjs";',
                    'import { C } from "./common.cjs";',
                    'export declare const value: E | C;'
                ]
                    .join('\n'),
                'esm.d.mts': [
                    'import { Missing } from "./leaf.js";',
                    'export declare const value: Missing;',
                    'export type E = string;'
                ]
                    .join('\n'),
                'common.d.cts': [
                    'import { Missing } from "./leaf.js";',
                    'export declare const value: Missing;',
                    'export type C = string;'
                ]
                    .join('\n'),
                'leaf.d.ts': 'export declare const present: string;\n'
            },
            'exports-graph'
        );

        assert.deepStrictEqual(issues, [
            'Package "known-extensions" failed TypeScript integrity in node16-esm: common.d.cts:1 TS2305: ' +
            "Module '\"./leaf.js\"' has no exported member 'Missing'.",
            'Package "known-extensions" failed TypeScript integrity in node16-esm: esm.d.mts:1 TS2305: ' +
            "Module '\"./leaf.js\"' has no exported member 'Missing'.",
            'Package "known-extensions" failed TypeScript integrity in bundler: common.d.cts:1 TS2305: ' +
            "Module '\"./leaf.js\"' has no exported member 'Missing'.",
            'Package "known-extensions" failed TypeScript integrity in bundler: esm.d.mts:1 TS2305: ' +
            "Module '\"./leaf.js\"' has no exported member 'Missing'."
        ]);
    });

    test('follows extensionless and index declaration imports', function () {
        const issues = checkDeclarations(
            'extensionless',
            { exports: { '.': { types: './index.d.ts', import: './index.js' } } },
            {
                'index.d.ts': [
                    'import { Plain } from "./plain";',
                    'import { Folder } from "./folder";',
                    'export declare const value: Folder | Plain;'
                ]
                    .join('\n'),
                'plain.d.ts': [
                    'import { Missing } from "./leaf.js";',
                    'export type Plain = Missing;'
                ]
                    .join('\n'),
                'folder/index.d.ts': [
                    'import { Missing } from "../leaf.js";',
                    'export type Folder = Missing;'
                ]
                    .join('\n'),
                'leaf.d.ts': 'export declare const present: string;\n'
            },
            'exports-graph'
        );

        assert.deepStrictEqual(issues, [
            'Package "extensionless" failed TypeScript integrity in node16-esm: folder/index.d.ts:1 TS2305: ' +
            "Module '\"../leaf.js\"' has no exported member 'Missing'.",
            'Package "extensionless" failed TypeScript integrity in node16-esm: plain.d.ts:1 TS2305: ' +
            "Module '\"./leaf.js\"' has no exported member 'Missing'.",
            'Package "extensionless" failed TypeScript integrity in bundler: folder/index.d.ts:1 TS2305: ' +
            "Module '\"../leaf.js\"' has no exported member 'Missing'.",
            'Package "extensionless" failed TypeScript integrity in bundler: plain.d.ts:1 TS2305: ' +
            "Module '\"./leaf.js\"' has no exported member 'Missing'."
        ]);
    });

    test('follows cyclic declaration imports once', function () {
        const issues = checkDeclarations(
            'cyclic-declarations',
            { exports: { '.': { types: './index.d.ts', import: './index.js' } } },
            {
                'index.d.ts': 'import { Leaf } from "./leaf.js";\nexport declare const value: Leaf;\n',
                'leaf.d.ts':
                    'import { Root } from "./index.js";\nexport type Leaf = Root;\nexport type Root = string;\n'
            },
            'exports-graph'
        );

        assert.deepStrictEqual(issues, [
            'Package "cyclic-declarations" failed TypeScript integrity in node16-esm: leaf.d.ts:1 TS2305: ' +
            "Module '\"./index.js\"' has no exported member 'Root'.",
            'Package "cyclic-declarations" failed TypeScript integrity in bundler: leaf.d.ts:1 TS2305: ' +
            "Module '\"./index.js\"' has no exported member 'Root'."
        ]);
    });

    test('reports a diagnostic message chain without flattening away its line breaks', function () {
        const issues = checkDeclarations(
            'diagnostic-chain',
            { types: './index.d.ts' },
            {
                'index.d.ts': [
                    'export interface A { value: string; }',
                    'export interface B extends A { value: number; }'
                ]
                    .join('\n')
            },
            'exports-graph'
        );

        assert.deepStrictEqual(issues, [
            [
                'Package "diagnostic-chain" failed TypeScript integrity in node16-esm: index.d.ts:2 TS2430: ' +
                "Interface 'B' incorrectly extends interface 'A'.",
                "  Types of property 'value' are incompatible.",
                "    Type 'number' is not assignable to type 'string'."
            ]
                .join('\n'),
            [
                'Package "diagnostic-chain" failed TypeScript integrity in bundler: index.d.ts:2 TS2430: ' +
                "Interface 'B' incorrectly extends interface 'A'.",
                "  Types of property 'value' are incompatible.",
                "    Type 'number' is not assignable to type 'string'."
            ]
                .join('\n')
        ]);
    });

    test('resolves installed dependency declarations imported by shipped declarations', function () {
        const issues = checkDeclarations(
            'external-types',
            {
                types: './index.d.ts',
                dependencies: { 'type-fest': '5.8.0' }
            },
            {
                'index.d.ts': [
                    'import type { PackageJson as PackageManifest } from "type-fest";',
                    'export type Manifest = PackageManifest;'
                ]
                    .join('\n')
            },
            'all'
        );

        assert.deepStrictEqual(issues, []);
    });

    test('resolves generated dependency declaration subpaths imported by shipped declarations', function () {
        const producer = publishedPackage(
            '@scope/core',
            manifest('@scope/core', {
                exports: {
                    '.': { types: './index.d.ts', import: './index.js' },
                    './lib/version-number.js': {
                        types: './lib/version-number.d.ts',
                        import: './lib/version-number.js'
                    },
                    './lib/type-only.d.ts': {
                        types: './lib/type-only.d.ts'
                    }
                }
            }),
            {
                'index.js': 'export const value = 1;\n',
                'index.d.ts': 'export declare const value: number;\n',
                'lib/version-number.js': 'export const version = "1.0.0";\n',
                'lib/version-number.d.ts': 'export type VersionNumber = string;\n',
                'lib/type-only.d.ts': 'export type TypeOnly = number;\n'
            }
        );
        const consumer = publishedPackage(
            'consumer',
            manifest('consumer', {
                types: './index.d.ts',
                dependencies: { '@scope/core': '0.0.0' }
            }),
            {
                'index.js': 'export const value = 1;\n',
                'index.d.ts': [
                    'import type { VersionNumber } from "@scope/core/lib/version-number.js";',
                    'import type { TypeOnly } from "@scope/core/lib/type-only.d.ts";',
                    'export type ConsumerVersion = VersionNumber | TypeOnly;'
                ]
                    .join('\n')
            }
        );

        const issues = summarizeDeclarationIntegrity(
            'consumer',
            consumer,
            'all',
            new Map([
                [ '@scope/core', producer ],
                [ 'consumer', consumer ]
            ])
        );

        assert.deepStrictEqual(issues, []);
    });

    suite('dependency exports', function () {
        test('rejects generated dependency declaration subpaths hidden by package exports', function () {
            const producer = publishedPackage(
                '@scope/core',
                manifest('@scope/core', {
                    exports: {
                        '.': { types: './index.d.ts', import: './index.js' },
                        './protocol.js': {
                            types: './protocol.d.ts',
                            import: './protocol.js'
                        }
                    }
                }),
                {
                    'index.js': 'export const value = 1;\n',
                    'index.d.ts': 'export declare const value: number;\n',
                    'protocol.js': 'export const protocol = 1;\n',
                    'protocol.d.ts': 'export type Protocol = string;\n',
                    'protocol/assertion-reference.d.ts': 'export type CompositeAssertionReference = string;\n'
                }
            );
            const consumer = publishedPackage(
                'consumer',
                manifest('consumer', {
                    types: './index.d.ts',
                    dependencies: { '@scope/core': '0.0.0' }
                }),
                {
                    'index.js': 'export const value = 1;\n',
                    'index.d.ts': [
                        'import type { CompositeAssertionReference } from "@scope/core/protocol/assertion-reference.js";',
                        'export type ConsumerReference = CompositeAssertionReference;'
                    ]
                        .join('\n')
                }
            );

            const issues = summarizeDeclarationIntegrity(
                'consumer',
                consumer,
                'all',
                new Map([
                    [ '@scope/core', producer ],
                    [ 'consumer', consumer ]
                ])
            );

            assert.deepStrictEqual(issues, [
                'Package "consumer" failed TypeScript integrity in node16-esm: index.d.ts:1 TS2307: ' +
                "Cannot find module '@scope/core/protocol/assertion-reference.js' or its corresponding type declarations.",
                'Package "consumer" failed TypeScript integrity in bundler: index.d.ts:1 TS2307: ' +
                "Cannot find module '@scope/core/protocol/assertion-reference.js' or its corresponding type declarations."
            ]);
        });

        test('rejects generated dependency JavaScript subpaths hidden by package exports', function () {
            const producer = publishedPackage(
                '@scope/core',
                manifest('@scope/core', {
                    exports: {
                        '.': { types: './index.d.ts', import: './index.js' },
                        './protocol.js': {
                            types: './protocol.d.ts',
                            import: './protocol.js'
                        }
                    }
                }),
                {
                    'index.js': 'export const value = 1;\n',
                    'index.d.ts': 'export declare const value: number;\n',
                    'protocol.js': 'export const protocol = 1;\n',
                    'protocol.d.ts': 'export type Protocol = string;\n',
                    'protocol/assertion-reference.js': 'export const assertionReference = 1;\n'
                }
            );
            const consumer = publishedPackage(
                'consumer',
                manifest('consumer', {
                    types: './index.d.ts',
                    dependencies: { '@scope/core': '0.0.0' }
                }),
                {
                    'index.js': [
                        'import { assertionReference } from "@scope/core/protocol/assertion-reference.js";',
                        'export const value = assertionReference;'
                    ]
                        .join('\n'),
                    'index.d.ts': 'export declare const value: number;\n'
                }
            );

            const issues = summarizeDeclarationIntegrity(
                'consumer',
                consumer,
                'all',
                new Map([
                    [ '@scope/core', producer ],
                    [ 'consumer', consumer ]
                ])
            );

            assert.deepStrictEqual(issues, [
                'Package "consumer" failed TypeScript integrity in node16-esm: ' +
                '.packtory-javascript-imports.ts:1 TS2882: ' +
                "Cannot find module or type declarations for side-effect import of '@scope/core/protocol/assertion-reference.js'.",
                'Package "consumer" failed TypeScript integrity in bundler: ' +
                '.packtory-javascript-imports.ts:1 TS2882: ' +
                "Cannot find module or type declarations for side-effect import of '@scope/core/protocol/assertion-reference.js'."
            ]);
        });
    });
});
