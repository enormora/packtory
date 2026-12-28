import assert from 'node:assert';
import { suite, test } from 'mocha';
import { fake, type SinonSpy } from 'sinon';
import { checkPublishedPackage } from '../../test-libraries/check-fixtures.ts';
import {
    createDeclarationIntegritySummarizer,
    type DeclarationIntegritySummarizer
} from './type-script-declaration-integrity.ts';
import type { DeclarationDiagnostic, DeclarationProject } from './type-script-declaration-project.ts';

type FakeProjectParts = {
    readonly modeLabel: string;
    readonly diagnostics: readonly DeclarationDiagnostic[];
    readonly specifiers: Readonly<Record<string, readonly string[]>>;
    readonly publicEntrypointPaths: readonly string[];
};

function fakeProject(parts: FakeProjectParts): DeclarationProject {
    return {
        modeLabel: parts.modeLabel,
        publicEntrypointPaths: parts.publicEntrypointPaths,
        moduleSpecifiersOf(declarationPath) {
            return parts.specifiers[declarationPath] ?? [];
        },
        listDiagnostics(declarationPaths) {
            return parts.diagnostics.filter(function (item) {
                return declarationPaths.has(item.declarationPath);
            });
        }
    };
}

function diagnostic(declarationPath: string): DeclarationDiagnostic {
    return {
        declarationPath,
        line: 1,
        code: 2305,
        message: "Module '\"./internal.js\"' has no exported member 'Missing'."
    };
}

function projectWith(
    modeLabel: string,
    diagnostics: readonly DeclarationDiagnostic[]
): DeclarationProject {
    return fakeProject({ modeLabel, diagnostics, specifiers: {}, publicEntrypointPaths: [] });
}

type SummarizeOptions = {
    readonly manifestContent: string;
    readonly files: Readonly<Record<string, string>>;
    readonly projects: readonly DeclarationProject[];
    readonly declarationMode: Parameters<DeclarationIntegritySummarizer>[2];
};

function summarize(options: SummarizeOptions): readonly string[] {
    const summarizeDeclarationIntegrity = createDeclarationIntegritySummarizer({
        createDeclarationProjects: fake.returns(options.projects) as SinonSpy
    });

    return summarizeDeclarationIntegrity(
        'package',
        checkPublishedPackage('package', options.manifestContent, options.files),
        options.declarationMode,
        new Map()
    );
}

const brokenIndexFiles = {
    'index.js': 'export const value = 1;\n',
    'index.d.ts': 'import { Missing } from "./internal.js";\n',
    'internal.d.ts': 'export declare const present: string;\n'
};

suite('type-script-declaration-integrity', function () {
    test('passes the manifest and every packaged file to the project factory', function () {
        const createDeclarationProjects = fake.returns([]);
        const summarizeDeclarationIntegrity = createDeclarationIntegritySummarizer({
            createDeclarationProjects: createDeclarationProjects as SinonSpy
        });

        summarizeDeclarationIntegrity(
            'package',
            checkPublishedPackage('package', '{"types":"./index.d.ts"}', { 'index.d.ts': 'export {};\n' }),
            'all',
            new Map([
                [
                    'package',
                    checkPublishedPackage('package', '{"types":"./index.d.ts"}', {
                        'index.d.ts': 'export {};\n'
                    })
                ],
                [
                    'dependency',
                    checkPublishedPackage('dependency', '{"types":"./index.d.ts"}', {
                        'index.d.ts': 'export type Dependency = string;\n'
                    })
                ]
            ])
        );

        assert.deepStrictEqual(createDeclarationProjects.args, [ [
            'package',
            [
                { filePath: 'package.json', content: '{"types":"./index.d.ts"}' },
                { filePath: 'index.d.ts', content: 'export {};\n' }
            ],
            [
                {
                    packageName: 'package',
                    packageFiles: [
                        { filePath: 'package.json', content: '{"types":"./index.d.ts"}' },
                        { filePath: 'index.d.ts', content: 'export {};\n' }
                    ]
                },
                {
                    packageName: 'dependency',
                    packageFiles: [
                        { filePath: 'package.json', content: '{"types":"./index.d.ts"}' },
                        { filePath: 'index.d.ts', content: 'export type Dependency = string;\n' }
                    ]
                }
            ]
        ] ]);
    });

    test('reports a diagnostic per compiler mode with its mode label', function () {
        const issues = summarize({
            manifestContent: '{"types":"./index.d.ts"}',
            files: brokenIndexFiles,
            projects: [
                projectWith('node16-esm', [ diagnostic('index.d.ts') ]),
                projectWith('bundler', [ diagnostic('index.d.ts') ])
            ],
            declarationMode: 'all'
        });

        assert.deepStrictEqual(issues, [
            'Package "package" failed TypeScript integrity in node16-esm: index.d.ts:1 TS2305: ' +
            "Module '\"./internal.js\"' has no exported member 'Missing'.",
            'Package "package" failed TypeScript integrity in bundler: index.d.ts:1 TS2305: ' +
            "Module '\"./internal.js\"' has no exported member 'Missing'."
        ]);
    });

    test('reports the line and the code of a diagnostic', function () {
        const issues = summarize({
            manifestContent: '{"types":"./index.d.ts"}',
            files: brokenIndexFiles,
            projects: [
                fakeProject({
                    modeLabel: 'node16-esm',
                    diagnostics: [
                        { declarationPath: 'index.d.ts', line: 7, code: 2430, message: 'incompatible\n  details' }
                    ],
                    specifiers: {},
                    publicEntrypointPaths: []
                })
            ],
            declarationMode: 'all'
        });

        assert.deepStrictEqual(issues, [
            'Package "package" failed TypeScript integrity in node16-esm: index.d.ts:7 TS2430: incompatible\n  details'
        ]);
    });

    test('ignores diagnostics of files the package does not ship as declarations', function () {
        const issues = summarize({
            manifestContent: '{"types":"./index.d.ts"}',
            files: brokenIndexFiles,
            projects: [
                fakeProject({
                    modeLabel: 'node16-esm',
                    diagnostics: [ diagnostic('../../typescript/lib/lib.es5.d.ts'), diagnostic('package.json') ],
                    specifiers: {},
                    publicEntrypointPaths: []
                })
            ],
            declarationMode: 'all'
        });

        assert.deepStrictEqual(issues, []);
    });

    test('reports JavaScript diagnostics only for files shipped by this package', function () {
        const issues = summarize({
            manifestContent: '{"types":"./index.d.ts"}',
            files: { ...brokenIndexFiles, 'run.cjs': 'require("./index.js");', 'private.mjs': 'export {};' },
            projects: [
                fakeProject({
                    modeLabel: 'JavaScript',
                    diagnostics: [
                        diagnostic('run.cjs'),
                        diagnostic('private.mjs'),
                        diagnostic('index.d.ts'),
                        diagnostic('../dependency/index.js'),
                        diagnostic('.packtory-consumer-entrypoints.ts')
                    ],
                    specifiers: {},
                    publicEntrypointPaths: [ '.packtory-consumer-entrypoints.ts' ]
                })
            ],
            declarationMode: 'javascript'
        });

        assert.deepStrictEqual(issues, [
            'Package "package" failed TypeScript integrity in JavaScript: run.cjs:1 TS2305: ' +
            "Module '\"./internal.js\"' has no exported member 'Missing'.",
            'Package "package" failed TypeScript integrity in JavaScript: private.mjs:1 TS2305: ' +
            "Module '\"./internal.js\"' has no exported member 'Missing'."
        ]);
    });

    test('checks every packaged declaration in the "all" mode', function () {
        const issues = summarize({
            manifestContent: '{"types":"./index.d.ts"}',
            files: brokenIndexFiles,
            projects: [
                projectWith('node16-esm', [ diagnostic('internal.d.ts') ])
            ],
            declarationMode: 'all'
        });

        assert.deepStrictEqual(issues, [
            'Package "package" failed TypeScript integrity in node16-esm: internal.d.ts:1 TS2305: ' +
            "Module '\"./internal.js\"' has no exported member 'Missing'."
        ]);
    });

    test('ignores declarations that no export reaches in the "exports-graph" mode', function () {
        const issues = summarize({
            manifestContent: '{"types":"./index.d.ts"}',
            files: {
                'index.d.ts': 'export declare const value: number;\n',
                'private.d.ts': 'import { Missing } from "./internal.js";\n',
                'internal.d.ts': 'export declare const present: string;\n'
            },
            projects: [
                projectWith('node16-esm', [ diagnostic('private.d.ts') ])
            ],
            declarationMode: 'exports-graph'
        });

        assert.deepStrictEqual(issues, []);
    });

    test('checks declarations reachable from an export in the "exports-graph" mode', function () {
        const issues = summarize({
            manifestContent: '{"exports":{".":{"types":"./index.d.ts"}}}',
            files: {
                'index.d.ts': 'export * from "./reachable.js";\n',
                'reachable.d.ts': 'import { Missing } from "./internal.js";\n',
                'internal.d.ts': 'export declare const present: string;\n'
            },
            projects: [
                fakeProject({
                    modeLabel: 'node16-esm',
                    diagnostics: [ diagnostic('reachable.d.ts') ],
                    specifiers: { 'index.d.ts': [ './reachable.js' ] },
                    publicEntrypointPaths: []
                })
            ],
            declarationMode: 'exports-graph'
        });

        assert.deepStrictEqual(issues, [
            'Package "package" failed TypeScript integrity in node16-esm: reachable.d.ts:1 TS2305: ' +
            "Module '\"./internal.js\"' has no exported member 'Missing'."
        ]);
    });

    test('reports generated public consumer entrypoint diagnostics in the "exports-graph" mode', function () {
        const issues = summarize({
            manifestContent: '{"exports":{".":{"types":"./index.d.ts"}}}',
            files: { 'index.d.ts': 'export declare const value: number;\n' },
            projects: [
                fakeProject({
                    modeLabel: 'node16-esm',
                    diagnostics: [ diagnostic('.packtory-consumer-entrypoints.ts') ],
                    specifiers: {},
                    publicEntrypointPaths: [ '.packtory-consumer-entrypoints.ts' ]
                })
            ],
            declarationMode: 'exports-graph'
        });

        assert.deepStrictEqual(issues, [
            'Package "package" failed TypeScript integrity in node16-esm: .packtory-consumer-entrypoints.ts:1 TS2305: ' +
            "Module '\"./internal.js\"' has no exported member 'Missing'."
        ]);
    });
});
