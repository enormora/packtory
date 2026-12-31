import assert from 'node:assert';
import { suite, test } from 'mocha';
import { SyntaxKind } from 'ts-morph';
import {
    createPackageBundle,
    topLevelValue,
    valueInBundle,
    type PackageFiles
} from '../../../source/test-libraries/package-evaluation-fixtures.ts';
import { createFunctionEvaluation } from '../../../source/dead-code-eliminator/evaluation/function-evaluation.ts';
import { createSourceEvaluation } from '../../../source/dead-code-eliminator/evaluation/constant-evaluation.ts';
import { evaluated } from '../../../source/dead-code-eliminator/evaluation/primitive-value.ts';

const replaceable = 'export const make = { method() { let count = 0; count += 1; return count; }, ' +
    'replace() { this.method = () => 2; } };';
const importMake = 'import { make } from "color-lib";';

const capturedCounter = 'const read = (() => { let count = 1; function bump() { count += 1; } ' +
    'return () => count; })();';

const otherLibrary: PackageFiles = {
    '../other-lib/package.json': '{"type":"module","exports":"./index.js"}',
    '../other-lib/index.js': 'export const other = { run() { console.log("run"); } };'
};

function methodValue(bundle: PackageFiles, entry: string): unknown {
    return valueInBundle({
        analyzed: 'bundle',
        bundle,
        dependency: {
            'index.js': `${replaceable}\nexport default {};`,
            '/project/package.json': '{"type":"module"}',
            ...otherLibrary
        },
        entry,
        select: topLevelValue
    });
}

function assertTrusted(bundle: PackageFiles, trusted: boolean): void {
    const entry = Object.keys(bundle).find(function (name) {
        return name.startsWith('index.');
    }) ?? 'index.js';
    assert.strictEqual(
        JSON.stringify(methodValue(bundle, entry)) === JSON.stringify(evaluated(1)),
        trusted
    );
}

suite('package state trust', function () {
    suite('statement order and imports', function () {
        for (
            const [ name, bundle, trusted ] of [
                [ 'nothing runs before', { 'index.js': `${importMake}\nconst value = make.method();` }, true ],
                [
                    'an earlier statement changes the state',
                    { 'index.js': `${importMake}\nmake.replace();\nconst value = make.method();` },
                    false
                ],
                [
                    'a later statement changes the state',
                    { 'index.js': `${importMake}\nconst value = make.method();\nmake.replace();` },
                    true
                ],
                [
                    'a sibling module changes the state',
                    {
                        'index.js': `${importMake}\nconst value = make.method();`,
                        'sibling.js': `${importMake}\nmake.replace();`
                    },
                    false
                ],
                [
                    'the preceding statement closure reaches later statements through a sibling',
                    {
                        'index.js': `${importMake}\nconst value = make.method();\nmake.replace();`,
                        'sibling.js': `${importMake}\nconst observed = make.method();`
                    },
                    false
                ],
                [
                    'an importer changes the state afterwards',
                    {
                        'index.js': `${importMake}\nconst padding = "${'.'.repeat(80)}";\nconst value = make.method();`,
                        'entry.js': `import "./index.js";\n${importMake}\nmake.replace();`
                    },
                    true
                ],
                [
                    'an unrelated module never touches the package state',
                    {
                        'index.js': `${importMake}\nconst value = make.method();`,
                        'entry.js': `import "./index.js";\n${importMake}\nmake.replace();`,
                        'unrelated.js': 'export const untouched = 1;'
                    },
                    true
                ],
                [
                    'a cyclic importer changes the state',
                    {
                        'index.js': `import "./entry.js";\n${importMake}\nconst value = make.method();`,
                        'entry.js': `import "./index.js";\n${importMake}\nmake.replace();`
                    },
                    false
                ],
                [
                    'a function writes through the import',
                    {
                        'index.js': `${importMake}\nconst value = make.method();`,
                        'patch.js': `${importMake}\nexport function patch() { make.method = () => 3; }`
                    },
                    false
                ],
                [
                    'a function writes through an aliased import',
                    {
                        'index.js': `${importMake}\nconst value = make.method();`,
                        'patch.js':
                            'import { make as tool } from "color-lib";\nexport function patch() { tool.method = 3; }'
                    },
                    false
                ],
                [
                    'a function writes through a default import',
                    {
                        'index.js': `${importMake}\nconst value = make.method();`,
                        'patch.js': 'import tool from "color-lib";\nexport function patch() { tool.method = 3; }'
                    },
                    false
                ],
                [
                    'a function writes through a namespace import',
                    {
                        'index.js': `${importMake}\nconst value = make.method();`,
                        'patch.js':
                            'import * as tools from "color-lib";\nexport function patch() { tools.make.method = 3; }'
                    },
                    false
                ],
                [
                    'an earlier part of the same statement changes the state',
                    { 'index.js': `${importMake}\nconst first = make.replace(), value = make.method();` },
                    false
                ],
                [
                    'a transitive importer changes the state afterwards',
                    {
                        'index.js': `${importMake}\nconst value = make.method();`,
                        'middle.js': 'import "./index.js";',
                        'entry.js': `import "./middle.js";\n${importMake}\nmake.replace();`
                    },
                    true
                ],
                [
                    'an earlier call reaches the state through a bundle function',
                    {
                        'index.js': `${importMake}\nfunction helper() { make.replace(); }\nhelper();\n` +
                            'const value = make.method();'
                    },
                    false
                ],
                [
                    'earlier calls of mutually recursive bundle functions never reach the package',
                    {
                        'index.js': `${importMake}\nfunction first() { return second(); }\n` +
                            'function second() { return first(); }\nfirst();\nconst value = make.method();'
                    },
                    true
                ],
                [
                    'an earlier statement only uses another package',
                    {
                        'index.js': `${importMake}\nimport { other } from "other-lib";\nother.run();\n` +
                            'export function patch() { other.extra = 1; }\nconst value = make.method();'
                    },
                    true
                ],
                [
                    'an earlier statement reads a variable another evaluation captured',
                    {
                        'index.js': `${importMake}\n${capturedCounter}\n` +
                            'read() === 1 ? make.method() : make.replace();\nconst value = make.method();'
                    },
                    false
                ],
                [
                    'the value reads a variable another evaluation captured',
                    {
                        'index.js': `${importMake}\n${capturedCounter}\n` +
                            'const value = read() === 1 ? make.method() : 0;'
                    },
                    false
                ],
                [
                    'the bundle imports an unresolvable module',
                    { 'index.js': `import "./missing.js";\n${importMake}\nconst value = make.method();` },
                    true
                ],
                [
                    'a function only calls through the import',
                    {
                        'index.js': `${importMake}\nconst value = make.method();`,
                        'patch.js': `${importMake}\nexport function patch() { make.replace(); }`
                    },
                    true
                ]
            ] as const
        ) {
            test(`decides trust when ${name}`, function () {
                assertTrusted(bundle, trusted);
            });
        }
    });

    suite('statement kinds', function () {
        for (
            const [ statement, trusted ] of [
                [ 'function use() { return make.method(); }', true ],
                [ 'export { make };', true ],
                [ 'let pending, first = make.method();', true ],
                [ 'undeclaredGlobal;', true ],
                [ 'if (make()) {}', false ],
                [ 'let later;\nlater = make.method();', false ],
                [ 'if (make.method()) {}', false ],
                [ 'class Holder { read() { return make.method(); } }', true ],
                [ 'class Holder { tool = make.method(); }', true ],
                [ 'class Holder { static tool = make.method(); }', false ],
                [ 'class Holder { static { make.replace(); } }', false ],
                [ 'class Base {}\nclass Holder extends Base { read() { return make.method(); } }', false ],
                [ '@decorate class Holder { read() { return make.method(); } }', false ],
                [ 'class Holder { read() { return make.method(); } static tool = 1; }', false ],
                [ 'const first = make.replace();', false ],
                [ 'const first = make.method(), second = make.replace();', false ]
            ] as const
        ) {
            test(`treats an earlier ${statement} as ${trusted ? 'clean' : 'unknown'}`, function () {
                assertTrusted({ 'index.js': `${importMake}\n${statement}\nconst value = make.method();` }, trusted);
            });
        }

        for (
            const [ statement, trusted ] of [
                [ 'export default make.method();', true ],
                [ 'export default make.replace();', false ]
            ] as const
        ) {
            test(`evaluates an earlier ${statement}`, function () {
                assertTrusted({
                    'index.js': `${importMake}\nconst value = make.method();`,
                    'sibling.js': `${importMake}\n${statement}`
                }, trusted);
            });
        }

        test('treats earlier type declarations as clean', function () {
            assertTrusted({
                'index.ts': `${importMake}\ninterface Shape { tool: typeof make; }\ntype Tool = typeof make.method;\n` +
                    'const value = make.method();\nexport type { Shape, Tool };'
            }, true);
        });

        test('follows the implementation of an overloaded bundle function', function () {
            assertTrusted({
                'index.ts':
                    `${importMake}\nfunction helper(): void;\nfunction helper(input?: number) { make.replace(); }\n` +
                    'helper();\nconst value = make.method();'
            }, false);
        });

        test('ignores declaration files when following references', function () {
            assertTrusted({
                'index.js': `${importMake}\nhelper();\nconst value = make.method();`,
                'helper.d.ts': 'declare function helper(tool?: typeof import("color-lib").make): void;\n' +
                    'declare namespace Tools { const tool: typeof import("color-lib").make; }'
            }, true);
        });
    });

    suite('evaluation context', function () {
        test('forgets a removed write when evaluating a new statement', function () {
            const source = createPackageBundle({
                analyzed: 'bundle',
                bundle: { 'index.js': `${importMake}\nmake.replace();\nconst value = make.method();` },
                dependency: { 'index.js': replaceable },
                entry: 'index.js'
            });
            assert.notDeepStrictEqual(createSourceEvaluation(source).knownValue(topLevelValue(source)), evaluated(1));
            source.getFirstDescendantByKindOrThrow(SyntaxKind.ExpressionStatement).remove();
            source.addStatements('const updated = make.method();');
            const updated = source.getVariableDeclarationOrThrow('updated').getInitializerOrThrow();
            assert.deepStrictEqual(createSourceEvaluation(source).knownValue(updated), evaluated(1));
        });

        test('does not trust state while a function body evaluates', function () {
            const value = valueInBundle({
                analyzed: 'bundle',
                bundle: { 'index.js': `${importMake}\nexport function read() { return make.method(); }` },
                dependency: { 'index.js': replaceable },
                entry: 'index.js',
                select(source) {
                    return source.getFirstDescendantByKindOrThrow(SyntaxKind.ReturnStatement).getExpressionOrThrow();
                }
            });
            assert.notDeepStrictEqual(value, evaluated(1));
        });

        for (
            const [ initialization, expected ] of [
                [ 'config.value = 2;', undefined ],
                [ 'config.value = 2;\nconfig.value = 1;', evaluated(1) ],
                [ 'export const copy = config.value;', evaluated(1) ],
                [ 'export default missing();', undefined ],
                [ 'export default config.value;', evaluated(1) ]
            ] as const
        ) {
            test(`decides trust after a package initialization runs ${initialization}`, function () {
                const value = valueInBundle({
                    analyzed: 'bundle',
                    bundle: { 'index.js': `${importMake}\nconst value = make.method();` },
                    dependency: {
                        'index.js':
                            `import { config } from "../other-lib/index.js";\n${initialization}\n${replaceable}`,
                        '../other-lib/package.json': '{"type":"module"}',
                        '../other-lib/index.js': 'export const config = { value: 1 };'
                    },
                    entry: 'index.js',
                    select: topLevelValue
                });
                assert.strictEqual(JSON.stringify(value) === JSON.stringify(evaluated(1)), expected !== undefined);
            });
        }

        test('keeps trust when the package imports a package whose initialization fails', function () {
            const value = valueInBundle({
                analyzed: 'bundle',
                bundle: { 'index.js': `${importMake}\nconst value = make.method();` },
                dependency: {
                    'index.js': `import "../other-lib/index.js";\n${replaceable}`,
                    '../other-lib/package.json': '{"type":"module"}',
                    '../other-lib/index.js': 'console.log("initialize");'
                },
                entry: 'index.js',
                select: topLevelValue
            });
            assert.deepStrictEqual(value, evaluated(1));
        });

        test('does not trust state while a function body evaluates for a call', function () {
            const source = createPackageBundle({
                analyzed: 'bundle',
                bundle: { 'index.js': `${importMake}\nexport function read() { return make.method(); }` },
                dependency: { 'index.js': replaceable },
                entry: 'index.js'
            });
            const value = createFunctionEvaluation(source).bodyValue(source.getFunctionOrThrow('read'));
            assert.notDeepStrictEqual(value, evaluated(1));
        });

        test('reads package state that changed during its own initialization', function () {
            const value = valueInBundle({
                analyzed: 'all',
                bundle: { 'index.js': `${importMake}\nconst value = make.method();` },
                dependency: { 'index.js': `${replaceable}\nmake.replace();` },
                entry: 'index.js',
                select: topLevelValue
            });
            assert.deepStrictEqual(value, evaluated(2));
        });
    });
});
