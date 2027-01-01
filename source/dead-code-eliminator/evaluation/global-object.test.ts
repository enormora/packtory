import assert from 'node:assert';
import { suite, test } from 'mocha';
import { topLevelValue, valueInBundle, valueWithPackage } from '../../test-libraries/package-evaluation-fixtures.ts';
import { createProject } from '../../test-libraries/typescript-project.ts';
import { resolveRuntimeModule } from '../runtime-module-resolution.ts';
import { evaluated } from './primitive-value.ts';
import { globalMemberValue } from './global-object.ts';
import { establishEvaluationEnvironment } from './evaluation-environment-establishment.ts';

const importMake = 'import { make } from "color-lib";';

function methodValue(bundle: string, methodBody: string): unknown {
    return valueInBundle({
        analyzed: 'bundle',
        bundle: {
            'index.js': bundle,
            'globals.d.ts': 'declare var declaredThing: number;\ndeclare var window: any;\n' +
                'declare var self: any;\ndeclare var global: any;'
        },
        dependency: {
            'index.js': 'globalThis.__colorConfig ?? (globalThis.__colorConfig = { mode: 1 });\n' +
                `export const make = { method() { ${methodBody} } };`
        },
        entry: 'index.js',
        select: topLevelValue
    });
}

const writingPackage = {
    'index.js': 'globalThis.__colorConfig ?? (globalThis.__colorConfig = { mode: 1 });\n' +
        'export const make = { method() { return globalThis.__colorConfig.mode; }, ' +
        'reset() { globalThis.__colorConfig = { mode: 2 }; } };'
};
const processInstallingPackage = {
    'index.js': 'const slot = { value: { mode: 1 }, writable: true, configurable: true };\n' +
        'const name = "process";\nObject.defineProperty(globalThis, name, slot);\n' +
        'export const make = { method() { return globalThis.process.mode; } };'
};
const evaluatingPackage = {
    'index.js': 'import { run } from "./helper.js";\n' +
        'globalThis.__colorConfig ?? (globalThis.__colorConfig = { mode: 1 });\n' +
        'export const make = { method() { return globalThis.__colorConfig.mode; }, run };',
    'helper.js': 'export function run(code) { return eval(code); }'
};

suite('global object', function () {
    for (
        const [ methodBody, expected ] of [
            [ 'return globalThis.__colorConfig.mode;', 1 ],
            [ 'return globalThis.__missing === undefined ? 2 : 3;', 2 ],
            [ 'return typeof globalThis.Symbol;', 'function' ]
        ] as const
    ) {
        test(`reads package state of the global object: ${methodBody}`, function () {
            assert.deepStrictEqual(
                methodValue(`${importMake}\nconst value = make.method();`, methodBody),
                evaluated(expected)
            );
        });
    }

    for (
        const [ bundle, methodBody ] of [
            [
                `${importMake}\nglobalThis["__colorConfig"] = { mode: 2 };\nconst value = make.method();`,
                'return globalThis.__colorConfig.mode;'
            ],
            [
                `${importMake}\nself["flag"] = 1;\nconst value = make.method();`,
                'return globalThis.__colorConfig.mode;'
            ],
            [
                `${importMake}\nwindow["flag"] = 1;\nconst value = make.method();`,
                'return globalThis.__colorConfig.mode;'
            ],
            [
                `${importMake}\nglobal["flag"] = 1;\nconst value = make.method();`,
                'return globalThis.__colorConfig.mode;'
            ],
            [
                `${importMake}\nexport function setup() { globalThis.__missing = 1; }\nconst value = make.method();`,
                'return globalThis.__missing;'
            ],
            [ `${importMake}\nconst value = make.method();`, 'return globalThis.declaredThing;' ]
        ] as const
    ) {
        test(`does not trust the global object when ${bundle.split('\n', 2)[1]} runs before reading ${methodBody}`, function () {
            assert.strictEqual(methodValue(bundle, methodBody), undefined);
        });
    }

    test('assumes a missing global only for package code', function () {
        const project = createProject();
        const bundle = project.createSourceFile('/project/source/input.js', 'export {};');
        const dependency = project.createSourceFile('/project/node_modules/lib/index.js', 'export {};');
        establishEvaluationEnvironment([ bundle ], resolveRuntimeModule);
        assert.deepStrictEqual(
            [ globalMemberValue('anything', bundle), globalMemberValue('anything', dependency) ],
            [ undefined, evaluated(undefined) ]
        );
    });

    test('does not assume that the host process is missing', function () {
        assert.strictEqual(
            methodValue(`${importMake}\nconst value = make.method();`, 'return typeof globalThis.process;'),
            undefined
        );
    });

    test('does not assume a missing global for bundle code', function () {
        assert.strictEqual(valueWithPackage('all', 'const value = globalThis.anything;', {}), undefined);
    });

    test('assumes that a host function does not define global properties', function () {
        assert.deepStrictEqual(
            methodValue(
                `${importMake}\nundeclaredSetup();\nconst value = make.method();`,
                'return globalThis.__colorConfig.mode;'
            ),
            evaluated(1)
        );
    });

    for (
        const [ name, setup, dependency, expected ] of [
            [ 'trusts it while no load-time code calls a writing function', '', writingPackage, evaluated(1) ],
            [
                'trusts it while the bundle leaves the installed process alone',
                '',
                processInstallingPackage,
                evaluated(1)
            ],
            [
                'distrusts it when the bundle writes a member of the installed process',
                'process.mode = 2;\n',
                processInstallingPackage,
                undefined
            ],
            [
                'distrusts it after load-time code calls a writing function',
                'make.reset();\n',
                writingPackage,
                undefined
            ],
            [ 'trusts it while no load-time code calls an evaluating function', '', evaluatingPackage, evaluated(1) ],
            [
                'distrusts it after load-time code calls an evaluating function',
                'make.run("1");\n',
                evaluatingPackage,
                undefined
            ]
        ] as const
    ) {
        test(`${name} of a package`, function () {
            const value = valueInBundle({
                analyzed: 'bundle',
                bundle: { 'index.js': `${importMake}\n${setup}const value = make.method();` },
                dependency,
                entry: 'index.js',
                select: topLevelValue
            });
            assert.deepStrictEqual(value, expected);
        });
    }
});
