import assert from 'node:assert';
import { suite, test } from 'mocha';
import { createProject } from '../../test-libraries/typescript-project.ts';
import { resolveRuntimeModule } from '../runtime-module-resolution.ts';
import { opaqueResult, type AbstractValue } from './abstract-value.ts';
import { createSourceEvaluation } from './constant-evaluation.ts';
import { evaluationEnvironmentOf } from './evaluation-environment.ts';
import { establishEvaluationEnvironment } from './evaluation-environment-establishment.ts';
import { evaluated } from './primitive-value.ts';

type PackageFiles = Readonly<Record<string, string>>;

function valueWithPackage(content: string, files: PackageFiles): AbstractValue | undefined {
    const project = createProject({
        withFiles: [
            { filePath: '/project/source/index.js', content: `${content}\nexport {};` },
            {
                filePath: '/project/node_modules/color-lib/package.json',
                content: '{"type":"module","exports":"./index.js"}'
            },
            ...Object.entries(files).map(function ([ name, fileContent ]) {
                if (name.startsWith('/')) {
                    return { filePath: name, content: fileContent };
                }
                const filePath = name.startsWith('../')
                    ? `/project/node_modules/${name.slice(3)}`
                    : `/project/node_modules/color-lib/${name}`;
                return { filePath, content: fileContent };
            })
        ]
    });
    establishEvaluationEnvironment(project.getSourceFiles(), [], resolveRuntimeModule);
    const source = project.getSourceFileOrThrow('/project/source/index.js');
    const expression = source.getVariableDeclarationOrThrow('value').getInitializerOrThrow();
    return createSourceEvaluation(source).knownValue(expression);
}

const formatter = [
    'const prefix = "[";',
    'const missing = undefined;',
    'export const wrap = (input) => prefix + input + (missing ?? "]");',
    'export function shout(input) { return input + "!"; }'
]
    .join('\n');

suite('package evaluation', function () {
    suite('re-export depth', function () {
        function reexportChain(hops: number): PackageFiles {
            const links = Array.from(Array.from({ length: hops }).keys(), function (index) {
                const content = index + 1 < hops ? `export * from "./hop-${String(index + 2)}.js";` : formatter;
                return [ `hop-${String(index + 1)}.js`, content ] as const;
            });
            return Object.fromEntries([ [ 'index.js', 'export * from "./hop-1.js";' ], ...links ]);
        }

        for (
            const [ hops, expected ] of [
                [ 64, evaluated('[a]') ],
                [ 65, undefined ]
            ] as const
        ) {
            test(`follows ${String(hops)} re-export hops only up to the limit`, function () {
                assert.deepStrictEqual(
                    valueWithPackage(
                        'import { wrap } from "color-lib";\nconst value = wrap("a");',
                        reexportChain(hops)
                    ),
                    expected
                );
            });
        }
    });

    for (
        const [ name, files ] of [
            [ 'declared exports', { 'index.js': formatter } ],
            [ 'star re-exports', { 'index.js': 'export * from "./base.js";', 'base.js': formatter } ],
            [
                'named re-exports',
                { 'index.js': 'export { wrap, shout } from "./base.js";', 'base.js': formatter }
            ],
            [
                'a named re-export after a namespace re-export',
                {
                    'index.js': 'export * as palette from "./base.js";\nexport { wrap, shout } from "./base.js";',
                    'base.js': formatter
                }
            ],
            [
                'an import cycle within the package',
                { 'index.js': `import "./base.js";\n${formatter}`, 'base.js': 'import "./index.js";' }
            ],
            [
                'a sibling module import read inside a function',
                {
                    'index.js': `import { prefix } from "./prefix.js";\n${
                        formatter.replace('const prefix = "[";', '')
                    }`,
                    'prefix.js': 'export const prefix = "[";'
                }
            ],
            [
                'an import cycle within a dependency package',
                {
                    'index.js': `import "../other-lib/first.js";\n${formatter}`,
                    '../other-lib/package.json': '{"type":"module"}',
                    '../other-lib/first.js': 'import "./second.js";',
                    '../other-lib/second.js': 'import "./first.js";'
                }
            ],
            [
                'an aliased import inside the package',
                {
                    'index.js': `import { start as prefix } from "./prefix.js";\n${
                        formatter.replace('const prefix = "[";', '')
                    }`,
                    'prefix.js': 'export const start = "[";'
                }
            ],
            [
                'a module constant holding the package namespace',
                {
                    'index.js': [
                        'import * as self from "./index.js";',
                        'const tools = self;',
                        'export const prefix = "[";',
                        'export const wrap = (input) => tools.prefix + input + "]";',
                        'export const shout = (input) => input + "!";'
                    ]
                        .join('\n')
                }
            ],
            [
                'local export specifiers of imported bindings',
                {
                    'index.js': 'import { wrap, shout } from "./base.js";\nexport { wrap, shout };',
                    'base.js': formatter
                }
            ],
            [
                'local export specifiers',
                {
                    'index.js': `${formatter.replaceAll('export ', '')}\nexport { wrap, shout };`
                }
            ]
        ] as const
    ) {
        test(`calls package functions found through ${name}`, function () {
            assert.deepStrictEqual(
                valueWithPackage('import { wrap, shout } from "color-lib";\nconst value = wrap(shout("a"));', files),
                evaluated('[a!]')
            );
        });
    }

    for (
        const [ name, files ] of [
            [ 'a namespace re-export', { 'index.js': 'export * as palette from "./base.js";', 'base.js': formatter } ],
            [ 'an unresolvable re-export', { 'index.js': 'export { wrap } from "./missing.js";' } ],
            [ 'a missing export', { 'index.js': formatter.replace('export const wrap', 'const wrap') } ],
            [
                'an import cycle through another package',
                {
                    'index.js': `import "../color-tools/loop.js";\n${formatter}`,
                    '../color-tools/package.json': '{"type":"module"}',
                    '../color-tools/loop.js': 'import "../color-lib/index.js";'
                }
            ],
            [
                'an import cycle through a module outside node_modules',
                {
                    'index.js': `import "../../source/helper.js";\n${formatter}`,
                    '/project/package.json': '{"type":"module"}',
                    '/project/source/helper.js': 'import "../node_modules/color-lib/index.js";'
                }
            ],
            [
                'a default import inside the package',
                {
                    'index.js': 'import prefix from "./prefix.js";\nexport const wrap = (input) => prefix + input;',
                    'prefix.js': 'export default "[";'
                }
            ],
            [
                'a write to a namespace member',
                {
                    'index.js':
                        'import * as self from "./index.js";\nexport const wrap = (input) => { self.wrap = input; return input; };'
                }
            ],
            [
                'an import cycle between a package and a package nested inside it',
                {
                    'index.js': `import "./node_modules/inner/index.js";\n${formatter}`,
                    'node_modules/inner/package.json': '{"type":"module"}',
                    'node_modules/inner/index.js': 'import "../../index.js";'
                }
            ],
            [
                'an import cycle between two scoped packages',
                {
                    'index.js': `import "../@acme/first/index.js";\n${formatter}`,
                    '../@acme/first/package.json': '{"type":"module"}',
                    '../@acme/first/index.js': 'import "../fresh/index.js";',
                    '../@acme/fresh/package.json': '{"type":"module"}',
                    '../@acme/fresh/index.js': 'import "../first/index.js";'
                }
            ],
            [
                'an import cycle between modules outside node_modules',
                {
                    'index.js': `import "../../source/first.js";\n${formatter}`,
                    '/project/package.json': '{"type":"module"}',
                    '/project/source/first.js': 'import "./second.js";',
                    '/project/source/second.js': 'import "./first.js";'
                }
            ],
            [
                'an unresolvable namespace import inside the package',
                {
                    'index.js':
                        'import * as missing from "./missing.js";\nexport const wrap = (input) => missing.prefix + input;'
                }
            ],
            [
                'an unresolvable named import inside the package',
                { 'index.js': 'import { prefix } from "./missing.js";\nexport const wrap = (input) => prefix + input;' }
            ],
            [
                'a local export specifier of an unresolvable import',
                { 'index.js': 'import { wrap } from "./missing.js";\nexport { wrap };' }
            ],
            [ 'a reassigned function', { 'index.js': 'export function wrap(input) { return input; }\nwrap = other;' } ],
            [ 'an unknown export name', { 'index.js': 'export { other as wrap };' } ],
            [ 'an exported class', { 'index.js': 'class wrap {}\nexport { wrap };' } ],
            [ 'a renamed re-export', {
                'index.js': 'export { other as unrelated } from "./base.js";',
                'base.js': `${formatter}\nexport default function (input) { return input; }`
            } ]
        ] as const
    ) {
        test(`keeps a package call unknown through ${name}`, function () {
            assert.deepStrictEqual(
                valueWithPackage('import { wrap } from "color-lib";\nconst value = wrap("a");', files),
                undefined
            );
        });
    }

    suite('package boundaries', function () {
        test('reads a package constant whose initializer cannot be evaluated as an unknown value', function () {
            assert.deepStrictEqual(
                valueWithPackage(
                    'import { current } from "color-lib";\nconst value = current;',
                    { 'index.js': 'export const current = compute();' }
                ),
                opaqueResult('value')
            );
        });

        test('does not re-export a default export through export star', function () {
            assert.deepStrictEqual(
                valueWithPackage('import wrap from "color-lib";\nconst value = wrap("a");', {
                    'index.js': 'export * from "./base.js";',
                    'base.js': `${formatter.replace('export const wrap', 'const wrap')}\nexport { wrap as default };`
                }),
                undefined
            );
        });

        test('reads missing and unknown namespace members', function () {
            const files = {
                'index.js': `${formatter}\nexport function reassigned() {}\nreassigned = other;`
            };
            assert.deepStrictEqual(
                valueWithPackage(
                    'import * as colors from "color-lib";\nconst value = colors.missing === undefined;',
                    files
                ),
                evaluated(true)
            );
            assert.deepStrictEqual(
                valueWithPackage('import * as colors from "color-lib";\nconst value = colors.reassigned;', files),
                opaqueResult('value')
            );
        });

        test('interprets a call through a re-exported namespace import of a package', function () {
            assert.deepStrictEqual(
                valueWithPackage('import { base } from "color-lib";\nconst value = base.wrap("a");', {
                    'index.js': 'import * as base from "./base.js";\nexport { base };',
                    'base.js': formatter
                }),
                evaluated('[a]')
            );
        });

        test('interprets a call through a namespace re-export of a package', function () {
            assert.deepStrictEqual(
                valueWithPackage('import { palette } from "color-lib";\nconst value = palette.wrap("a");', {
                    'index.js': 'export * as palette from "./base.js";',
                    'base.js': formatter
                }),
                evaluated('[a]')
            );
        });

        test('interprets a call of a package namespace member', function () {
            assert.deepStrictEqual(
                valueWithPackage('import * as colors from "color-lib";\nconst value = colors.wrap("a");', {
                    'index.js': formatter
                }),
                evaluated('[a]')
            );
        });

        test('provides no package module for an unregistered project', function () {
            const source = createProject().createSourceFile('/project/node_modules/color-lib/index.js', formatter);
            const module = evaluationEnvironmentOf(source).packageModule(source);
            const declaration = source.getVariableDeclarationOrThrow('prefix');

            assert.strictEqual(module.bindingValue(declaration), undefined);
            assert.deepStrictEqual(module.namespace(), opaqueResult('value'));
            assert.strictEqual(module.readConstant(declaration.getNameNode().asKindOrThrow(80)), undefined);
        });

        test('keeps reading a bundle constant before its declaration unknown inside a closure', function () {
            assert.strictEqual(
                valueWithPackage('const read = () => late;\nconst value = read();\nconst late = 1;', {}),
                undefined
            );
        });

        test('reads a namespace import of a package as an unknown value', function () {
            assert.deepStrictEqual(
                valueWithPackage('import * as colors from "color-lib";\nconst value = colors;', {
                    'index.js': 'export default function (input) { return input; }'
                }),
                opaqueResult('value')
            );
        });

        test('does not interpret a module outside of node_modules', function () {
            const project = createProject({
                withFiles: [
                    { filePath: '/project/package.json', content: '{"type":"module"}' },
                    {
                        filePath: '/project/source/index.js',
                        content: 'import { wrap } from "./format.js";\nconst value = wrap("a");\nexport {};'
                    },
                    { filePath: '/project/source/format.js', content: formatter }
                ]
            });
            establishEvaluationEnvironment(project.getSourceFiles(), [], resolveRuntimeModule);
            const source = project.getSourceFileOrThrow('/project/source/index.js');
            const expression = source.getVariableDeclarationOrThrow('value').getInitializerOrThrow();

            assert.strictEqual(createSourceEvaluation(source).knownValue(expression), undefined);
        });
    });

    suite('package values that stay unknown', function () {
        test('does not spread a package namespace', function () {
            assert.strictEqual(
                valueWithPackage(
                    'import * as colors from "color-lib";\nfunction run() { return { ...colors }; }\nconst value = run();',
                    { 'index.js': formatter }
                ),
                undefined
            );
        });

        test('does not trust an annotated getter whose body cannot be evaluated', function () {
            assert.strictEqual(
                valueWithPackage('import { make } from "color-lib";\nconst value = make();', {
                    'index.js': [
                        'export function make() {',
                        '    const o = { /* @__NO_SIDE_EFFECTS__ */ get v() { return compute(); } };',
                        '    return o.v;',
                        '}'
                    ]
                        .join('\n')
                }),
                undefined
            );
        });
    });

    suite('annotated package functions', function () {
        const annotated = [
            '/* @__NO_SIDE_EFFECTS__ */ export function tag(value) { return compute(value); }',
            'export function plain(value) { return compute(value); }',
            'export const keep = (input) => { const copy = input; return copy; };'
        ]
            .join('\n');

        test('trusts an annotated package function whose body cannot be evaluated', function () {
            assert.deepStrictEqual(
                valueWithPackage('import * as tools from "color-lib";\nconst value = tools.keep(tools.tag("a"));', {
                    'index.js': annotated
                }),
                opaqueResult('value')
            );
        });

        test('does not trust an unannotated package function whose body cannot be evaluated', function () {
            assert.strictEqual(
                valueWithPackage('import * as tools from "color-lib";\nconst value = tools.keep(tools.plain("a"));', {
                    'index.js': annotated
                }),
                undefined
            );
        });

        test('does not trust an annotated bundle function whose body cannot be evaluated', function () {
            assert.strictEqual(
                valueWithPackage(
                    'const tag = /* @__NO_SIDE_EFFECTS__ */ (value) => compute(value);\nconst value = tag("a");',
                    {}
                ),
                undefined
            );
        });

        test('trusts an annotated package function reached through a local alias', function () {
            assert.deepStrictEqual(
                valueWithPackage(
                    [
                        'import * as tools from "color-lib";',
                        'function run() { const tag = tools.tag; return tools.keep(tag("a")); }',
                        'const value = run();'
                    ]
                        .join('\n'),
                    { 'index.js': annotated }
                ),
                opaqueResult('value')
            );
        });

        test('interprets package imports when calling a package function through a bundle alias', function () {
            assert.deepStrictEqual(
                valueWithPackage(
                    'import { wrap } from "color-lib";\nconst format = wrap;\nconst value = format("a");',
                    {
                        'index.js': `import { prefix } from "./prefix.js";\n${
                            formatter.replace('const prefix = "[";', '')
                        }`,
                        'prefix.js': 'export const prefix = "[";'
                    }
                ),
                evaluated('[a]')
            );
        });

        test('interprets an import read inside a bundle function', function () {
            assert.deepStrictEqual(
                valueWithPackage(
                    'import { wrap } from "color-lib";\nfunction run() { const format = wrap; return format("a"); }\nconst value = run();',
                    { 'index.js': formatter }
                ),
                evaluated('[a]')
            );
        });
    });

    suite('module graph limits', function () {
        function chainedPackage(length: number): PackageFiles {
            const links = Array.from(Array.from({ length: length - 1 }).keys(), function (index) {
                const next = index + 2 < length ? `import "./link-${String(index + 2)}.js";` : '';
                return [ `link-${String(index + 1)}.js`, next ] as const;
            });
            return Object.fromEntries([ [ 'index.js', `import "./link-1.js";\n${formatter}` ], ...links ]);
        }

        function layeredPackage(layers: number): PackageFiles {
            const nodes = Array.from(Array.from({ length: layers }).keys(), function (index) {
                const layer = index + 1;
                const next = layer < layers
                    ? `import "./a-${String(layer + 1)}.js";import "./b-${String(layer + 1)}.js";`
                    : '';
                return [ [ `a-${String(layer)}.js`, next ], [ `b-${String(layer)}.js`, next ] ] as const;
            });
            return Object.fromEntries([
                [ 'index.js', `import "./a-1.js";import "./b-1.js";\n${formatter}` ],
                ...nodes.flat()
            ]);
        }

        for (
            const [ name, files, expected ] of [
                [ 'a chain at the expansion limit', chainedPackage(256), evaluated('[a]') ],
                [ 'a chain beyond the expansion limit', chainedPackage(257), undefined ],
                [
                    'a chain at the expansion limit that returns to the entry',
                    {
                        ...chainedPackage(256),
                        'link-255.js': 'import "./index.js";'
                    },
                    evaluated('[a]')
                ],
                [ 'a layered graph with many paths', layeredPackage(12), evaluated('[a]') ]
            ] as const
        ) {
            test(`reads a package export through ${name}`, function () {
                assert.deepStrictEqual(
                    valueWithPackage('import { wrap } from "color-lib";\nconst value = wrap("a");', files),
                    expected
                );
            });
        }
    });
});
