import assert from 'node:assert';
import { suite, test } from 'mocha';
import type { Expression } from 'ts-morph';
import { firstVariableInitializerExpression } from '../test-libraries/first-variable-initializer-expression.ts';
import { isPureExpression } from '../test-libraries/expression-purity-test-support.ts';
import {
    initializerFromProjectFiles,
    schemaPackageFile,
    schemaPackageManifest,
    type ProjectFile
} from './pure-expression-test-support.ts';

function pureBuilderPackage(): ProjectFile {
    return schemaPackageFile([
        'export const z = {',
        '  string() { return { check(rule) { return {}; } }; },',
        '  minimumLength(value) { return {}; },',
        '  number() { return {}; },',
        '  object(shape) { return { extend(extra) { return {}; } }; }',
        '};'
    ]
        .join('\n'));
}

function schemaExpression(content: readonly string[], packageFile: ProjectFile): Expression {
    return initializerFromProjectFiles([
        { filePath: '/project/source/index.ts', content: content.join('\n') },
        schemaPackageManifest(),
        packageFile
    ]);
}

function builderExpression(content: string): Expression {
    return schemaExpression([ content ], pureBuilderPackage());
}

suite('pure-expression builder facts', function () {
    suite('accepted builders', function () {
        test('proves local constants initialized from external builder chains', function () {
            const expression = schemaExpression([
                'import { z } from "schema-lib";',
                'const nameSchema = z.string().check(z.minimumLength(1));',
                'const userSchema = z.object({ name: nameSchema });',
                'const schema = userSchema.extend({ id: z.number() });'
            ], pureBuilderPackage());

            assert.strictEqual(isPureExpression(expression), true);
        });

        test('proves namespace builder aliases from external summaries', function () {
            const expression = schemaExpression(
                [
                    'import * as schemaLib from "schema-lib";',
                    'const z = schemaLib.z;',
                    'const baseSchema = z.object({});',
                    'const schema = baseSchema.extend({ value: z.string() });'
                ],
                schemaPackageFile([
                    'export const z = {',
                    '  string() { return {}; },',
                    '  object(shape) { return { extend(extra) { return {}; } }; }',
                    '};'
                ]
                    .join('\n'))
            );

            assert.strictEqual(isPureExpression(expression), true);
        });

        test('proves local constants initialized from external callable members', function () {
            const expression = schemaExpression([
                'import { z } from "schema-lib";',
                'const stringSchema = z.string;',
                'const schema = stringSchema();'
            ], pureBuilderPackage());

            assert.strictEqual(isPureExpression(expression), true);
        });

        test('proves reexported builder imports from external summaries', function () {
            const expression = initializerFromProjectFiles([
                {
                    filePath: '/project/source/index.ts',
                    content: [
                        'import { z } from "schema-lib";',
                        'const userSchema = z.object({ name: z.string() });',
                        'const schema = userSchema.extend({ id: z.number() });'
                    ]
                        .join('\n')
                },
                schemaPackageManifest(),
                schemaPackageFile('export { z } from "./schema.js";'),
                {
                    filePath: '/project/node_modules/schema-lib/schema.js',
                    content: [
                        'export const z = {',
                        '  string() { return {}; },',
                        '  number() { return {}; },',
                        '  object(shape) { return { extend(extra) { return {}; } }; }',
                        '};'
                    ]
                        .join('\n')
                }
            ]);

            assert.strictEqual(isPureExpression(expression), true);
        });

        test('proves arrays and object spreads of proven schema values', function () {
            const expression = schemaExpression([
                'import { z } from "schema-lib";',
                'const nameSchema = z.string();',
                'const userSchema = z.object({ name: nameSchema });',
                'const schema = { ...userSchema, entries: [nameSchema, z.number()] };'
            ], pureBuilderPackage());

            assert.strictEqual(isPureExpression(expression), true);
        });

        test('proves object spreads of external pure object imports', function () {
            const expression = schemaExpression([
                'import { z } from "schema-lib";',
                'const schema = { ...z };'
            ], pureBuilderPackage());

            assert.strictEqual(isPureExpression(expression), true);
        });

        test('proves object spreads from trusted pure import calls', function () {
            assert.strictEqual(
                isPureExpression(
                    schemaExpression(
                        [ 'import { makeSchema } from "schema-lib";', 'const schema = { ...makeSchema() };' ],
                        schemaPackageFile('export function makeSchema() { return {}; }')
                    )),
                true
            );
        });
    });

    suite('constants passed to imported calls', function () {
        for (
            const [ name, call, packageContent, expected ] of [
                [ 'a pure summarized call', 'make(base);', 'export function make(target) { return {}; }', true ],
                [
                    'a summarized call that defines a getter',
                    'make(base);',
                    'export function make(target) { Object.defineProperty(target, "x", { get() { return 1; } }); }',
                    false
                ],
                [
                    'a pure summarized call whose binding is mutated',
                    'make.extra = 1;\nmake(base);',
                    'export function make(target) { return {}; }',
                    false
                ]
            ] as const
        ) {
            test(`keeps a spread constant pure only after ${name}`, function () {
                const expression = schemaExpression(
                    [
                        'import { make } from "schema-lib";',
                        'const base = { value: 1 };',
                        call,
                        'const schema = { ...base };'
                    ],
                    schemaPackageFile(packageContent)
                );

                assert.strictEqual(isPureExpression(expression), expected);
            });
        }
    });

    suite('rejected builders', function () {
        test('rejects object spreads of relative imports without trusted object facts', function () {
            const expression = initializerFromProjectFiles([
                {
                    filePath: '/project/source/index.ts',
                    content: [
                        'import { z } from "./schema.js";',
                        'const schema = { ...z };'
                    ]
                        .join('\n')
                },
                {
                    filePath: '/project/source/schema.js',
                    content: 'export const z = { string() { return {}; } };'
                }
            ]);

            assert.strictEqual(isPureExpression(expression), false);
        });

        test('rejects object spreads of pure non-object values', function () {
            const expression = schemaExpression([
                'import { make } from "schema-lib";',
                'const value = make();',
                'const schema = { ...value };'
            ], schemaPackageFile('export function make() { return "value"; }'));

            assert.strictEqual(isPureExpression(expression), false);
        });

        test('rejects object spreads of let aliases to pure object values', function () {
            assert.strictEqual(
                isPureExpression(
                    builderExpression(
                        'import { z } from "schema-lib";\nlet builder = z;\nconst schema = { ...builder };'
                    )
                ),
                false
            );
        });

        test('rejects unknown schema-shaped calls', function () {
            const expression = firstVariableInitializerExpression(
                'declare const z: { object(shape: object): object; };\nconst schema = z.object({});'
            );

            assert.strictEqual(isPureExpression(expression), false);
        });

        test('rejects cyclic local builder aliases', function () {
            assert.strictEqual(
                isPureExpression(
                    builderExpression([
                        'const first = second;',
                        'const second = first;',
                        'const schema = first();'
                    ]
                        .join('\n'))),
                false
            );
        });

        test('rejects computed and element-access builder calls', function () {
            assert.strictEqual(
                isPureExpression(
                    builderExpression(
                        'import { z } from "schema-lib";\nconst method = "object";\nconst schema = z[method]({});'
                    )
                ),
                false
            );
            assert.strictEqual(
                isPureExpression(
                    builderExpression('import { z } from "schema-lib";\nconst schema = z["object"]({});')),
                false
            );
        });

        for (
            const mutation of [
                [ 'const builder = z;', 'const schema = builder.string();', 'builder.string = compute;' ],
                [ 'builder.string = compute;', 'const builder = z;', 'const schema = builder.string();' ],
                [
                    'const builder = z;',
                    'replaceString();',
                    'const schema = builder.string();',
                    'function replaceString() { builder.string = compute; }'
                ]
            ]
        ) {
            test(`rejects builder aliases mutated anywhere in the module: ${mutation.join(' ')}`, function () {
                const content = [ 'import { z } from "schema-lib";', ...mutation ].join('\n');

                assert.strictEqual(isPureExpression(builderExpression(content)), false);
            });
        }

        test('rejects mutated local builder aliases', function () {
            assert.strictEqual(
                isPureExpression(
                    builderExpression([
                        'import { z } from "schema-lib";',
                        'const builder = z;',
                        'builder.string = compute;',
                        'const schema = builder.string();'
                    ]
                        .join('\n'))),
                false
            );
            assert.strictEqual(
                isPureExpression(
                    builderExpression([
                        'import { z } from "schema-lib";',
                        'let builder = z;',
                        'builder = otherBuilder;',
                        'const schema = builder.string();'
                    ]
                        .join('\n'))),
                false
            );
            assert.strictEqual(
                isPureExpression(
                    builderExpression([
                        'import { z } from "schema-lib";',
                        'const builder = z;',
                        '++builder;',
                        'const schema = builder.string();'
                    ]
                        .join('\n'))),
                false
            );
            assert.strictEqual(
                isPureExpression(
                    builderExpression([
                        'import { z } from "schema-lib";',
                        'const builder = z;',
                        'builder--;',
                        'const schema = builder.string();'
                    ]
                        .join('\n'))),
                false
            );
            assert.strictEqual(
                isPureExpression(
                    builderExpression([
                        'import { make } from "schema-lib";',
                        'const builder = make;',
                        'builder.extra = compute;',
                        'const schema = builder();'
                    ]
                        .join('\n'))),
                false
            );
            assert.strictEqual(
                isPureExpression(
                    builderExpression([
                        'import { z } from "schema-lib";',
                        'const value = compute();',
                        'value.x = 1;',
                        'const schema = value.string();'
                    ]
                        .join('\n'))),
                false
            );
        });
    });

    suite('getter-backed builders', function () {
        for (
            const [ getter, expected ] of [
                [ 'get string() { return function () { return {}; }; }', true ],
                [ 'get string() { console.log("read"); return function () { return {}; }; }', false ]
            ] as const
        ) {
            test(`interprets getter-backed builder properties: ${getter}`, function () {
                const expression = schemaExpression([
                    'import { z } from "schema-lib";',
                    'const schema = z.string();'
                ], schemaPackageFile(`export const z = { ${getter} };`));

                assert.strictEqual(isPureExpression(expression), expected);
            });
        }
    });
});
