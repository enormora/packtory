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
                return { filePath: `/project/node_modules/color-lib/${name}`, content: fileContent };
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
            [ 'a re-export cycle', {
                'index.js': 'export * from "./base.js";',
                'base.js': 'export * from "./index.js";'
            } ],
            [
                'an import cycle',
                { 'index.js': `import "./base.js";\n${formatter}`, 'base.js': 'import "./index.js";' }
            ],
            [ 'a reassigned function', { 'index.js': 'export function wrap(input) { return input; }\nwrap = other;' } ],
            [ 'an unknown export name', { 'index.js': 'export { other as wrap };' } ],
            [ 'an exported class', { 'index.js': 'class wrap {}\nexport { wrap };' } ],
            [ 'a renamed re-export', {
                'index.js': 'export { other as unrelated } from "./base.js";',
                'base.js': `${formatter}\nexport default function (input) { return input; }`
            } ],
            [ 'a package constant read through a sibling import', {
                'index.js': 'import { prefix } from "./prefix.js";\nexport const wrap = (input) => prefix + input;',
                'prefix.js': 'export const prefix = "[";'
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

        test('does not read a package when the import is a member path', function () {
            assert.deepStrictEqual(
                valueWithPackage('import * as colors from "color-lib";\nconst value = colors.wrap("a");', {
                    'index.js': formatter
                }),
                undefined
            );
        });

        test('provides no package module for an unregistered project', function () {
            const source = createProject().createSourceFile('/project/node_modules/color-lib/index.js', formatter);
            const module = evaluationEnvironmentOf(source).packageModule(source);
            const declaration = source.getVariableDeclarationOrThrow('prefix');

            assert.strictEqual(module.bindingValue(declaration), undefined);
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
