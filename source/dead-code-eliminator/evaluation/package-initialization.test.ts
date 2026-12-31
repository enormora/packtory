import assert from 'node:assert';
import { suite, test } from 'mocha';
import { constant } from 'remeda';
import type { SourceFile } from 'ts-morph';
import { valueWithPackage } from '../../test-libraries/package-evaluation-fixtures.ts';
import { createProject } from '../../test-libraries/typescript-project.ts';
import { opaqueResult } from './abstract-value.ts';
import { createPackageState } from './package-initialization.ts';
import type { ModuleEvaluation } from './package-module-initialization.ts';
import { evaluated } from './primitive-value.ts';

type BundleWithPackages = {
    readonly bundle: SourceFile;
    readonly first: SourceFile;
    readonly second: SourceFile;
    readonly side: SourceFile;
};

function createBundleWithPackages(): BundleWithPackages {
    const project = createProject();
    return {
        bundle: project.createSourceFile('/index.js', 'import "first";'),
        first: project.createSourceFile('/node_modules/first/index.js', ''),
        second: project.createSourceFile('/node_modules/second/index.js', ''),
        side: project.createSourceFile('/node_modules/second/side.js', '')
    };
}

suite('package module initialization', function () {
    suite('initialized modules', function () {
        test('discovers new entry points added to the bundle between package initializations', function () {
            const { bundle, first, second, side } = createBundleWithPackages();
            const entries = new Map([ [ 'first', first ], [ 'second/side', side ] ]);
            const state = createPackageState([ bundle ], function (specifier) {
                return entries.get(specifier);
            });
            const initialized: string[] = [];
            function recordInitialization(module: SourceFile): ModuleEvaluation {
                initialized.push(module.getFilePath());
                return { call: constant(undefined), readConstant: constant(undefined) };
            }
            state.scopeOf(first, recordInitialization);
            bundle.addImportDeclaration({ moduleSpecifier: 'second/side' });
            state.scopeOf(second, recordInitialization);
            assert.deepStrictEqual(initialized, [ first.getFilePath(), side.getFilePath(), second.getFilePath() ]);
        });

        test('leaves the modules of an imported package to the initialization of that package', function () {
            const project = createProject({
                withFiles: [
                    { filePath: '/index.js', content: 'import "first";' },
                    { filePath: '/node_modules/first/index.mjs', content: 'import "../second/index.mjs";' },
                    { filePath: '/node_modules/second/index.mjs', content: 'export {};' }
                ]
            });
            const first = project.getSourceFileOrThrow('/node_modules/first/index.mjs');
            const initialized: string[] = [];
            createPackageState([ project.getSourceFileOrThrow('/index.js') ], constant(first)).scopeOf(
                first,
                function (module) {
                    initialized.push(module.getFilePath());
                    return { call: constant(undefined), readConstant: constant(undefined) };
                }
            );
            assert.deepStrictEqual(initialized, [ first.getFilePath() ]);
        });
    });

    test('initializes a dependency package that the bundle does not import', function () {
        assert.deepStrictEqual(
            valueWithPackage(
                'bundle',
                'import { wrap } from "color-lib";\nconst value = wrap("a");',
                {
                    'index.js': 'import { prefix } from "../other-lib/index.js";\n' +
                        'export const wrap = (input) => prefix + input;',
                    '../other-lib/package.json': '{"type":"module"}',
                    '../other-lib/index.js': 'export const prefix = "[";'
                }
            ),
            evaluated('[a')
        );
    });

    suite('writes to another package', function () {
        for (
            const [ initialization, expected ] of [
                [ 'config.value = 2;', undefined ],
                [ 'config.value = 2;\nconfig.value = 1;', evaluated(1) ]
            ] as const
        ) {
            test(`evaluates a package whose initialization runs ${initialization} on another package`, function () {
                const value = valueWithPackage(
                    'bundle',
                    'import { read } from "color-lib";\nconst value = read();',
                    {
                        'index.js': `import { config } from "../other-lib/index.js";\n${initialization}\n` +
                            'const state = { count: 1 };\nexport const read = () => state.count;',
                        '../other-lib/package.json': '{"type":"module"}',
                        '../other-lib/index.js': 'export const config = { value: 1 };'
                    }
                );
                assert.deepStrictEqual(value, expected);
            });
        }
    });

    test('leaves a module with dynamic scope uninitialized', function () {
        assert.strictEqual(
            valueWithPackage('all', 'import { wrap } from "color-lib";\nconst value = wrap("a");', {
                'index.js': 'export const wrap = (input) => input;\neval("");'
            }),
            undefined
        );
    });

    test('reads objects from before a failed statement as unknown', function () {
        const files = {
            'index.js': 'const state = { count: 1 };\nmissing();\nexport const copy = state.count;\n' +
                'export const after = 2;'
        };
        assert.deepStrictEqual(
            valueWithPackage('all', 'import { copy } from "color-lib";\nconst value = copy;', files),
            opaqueResult('value')
        );
        assert.deepStrictEqual(
            valueWithPackage('all', 'import { after } from "color-lib";\nconst value = after;', files),
            evaluated(2)
        );
    });

    for (
        const [ name, defaultExport, expected ] of [
            [ 'known', 'export default 1;', evaluated(1) ],
            [ 'unknown', 'export default missing();', opaqueResult('value') ]
        ] as const
    ) {
        test(`reads objects from before ${defaultExport} as ${name}`, function () {
            assert.deepStrictEqual(
                valueWithPackage('all', 'import { copy } from "color-lib";\nconst value = copy;', {
                    'index.js': `const state = { count: 1 };\n${defaultExport}\nexport const copy = state.count;`
                }),
                expected
            );
        });
    }

    test('reads a binding of a module whose initialization has not finished as unknown', function () {
        assert.deepStrictEqual(
            valueWithPackage('all', 'import { early } from "color-lib";\nconst value = early;', {
                'index.js': 'export { early } from "./reader.js";\nexport const prefix = "[";',
                'reader.js': 'import { prefix } from "./index.js";\nexport const early = prefix.length;'
            }),
            opaqueResult('value')
        );
    });

    suite('failing declarations', function () {
        for (
            const [ kind, expected ] of [
                [ 'let', evaluated(2) ],
                [ 'const', opaqueResult('value') ]
            ] as const
        ) {
            test(`keeps a ${kind} binding whose initializer fails assignable only as declared`, function () {
                assert.deepStrictEqual(
                    valueWithPackage('all', 'import { read } from "color-lib";\nconst value = read;', {
                        'index.js': `${kind} state = missing();\nstate = 2;\nexport const read = state;`
                    }),
                    expected
                );
            });
        }

        test('reads a binding whose initializer fails as unknown from later functions', function () {
            assert.deepStrictEqual(
                valueWithPackage('all', 'import { wrap } from "color-lib";\nconst value = wrap("a");', {
                    'index.js': 'const state = missing();\nexport const wrap = (input) => [ state, input ][1];'
                }),
                evaluated('a')
            );
        });

        test('keeps bindings of the same statement initialized before a failing declarator', function () {
            assert.deepStrictEqual(
                valueWithPackage('all', 'import { first } from "color-lib";\nconst value = first;', {
                    'index.js': 'export const first = 1, second = missing();'
                }),
                evaluated(1)
            );
        });
    });

    test('reads a binding of an unfinished module as an unknown value', function () {
        assert.notDeepStrictEqual(
            valueWithPackage('all', 'import { early } from "color-lib";\nconst value = early;', {
                'index.js': 'export { early } from "./reader.js";\nexport const prefix = "[";',
                'reader.js': 'import { prefix } from "./index.js";\nexport const early = typeof prefix;'
            }),
            evaluated('object')
        );
    });
});
