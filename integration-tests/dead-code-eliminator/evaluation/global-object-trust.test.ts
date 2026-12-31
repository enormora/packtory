import assert from 'node:assert';
import { suite, test } from 'mocha';
import { topLevelValue, valueInBundle } from '../../../source/test-libraries/package-evaluation-fixtures.ts';
import { evaluated } from '../../../source/dead-code-eliminator/evaluation/primitive-value.ts';

const readerPackage = 'globalThis.__colorConfig ?? (globalThis.__colorConfig = { mode: 1 });\n' +
    'export const make = { mode() { return globalThis.__colorConfig.mode; }, symbol() { return typeof globalThis.Symbol; } };';

function readValue(bundle: string, otherPackage: string, read: 'mode' | 'symbol'): unknown {
    return valueInBundle({
        analyzed: 'bundle',
        bundle: {
            'index.js': `import { make } from "color-lib";\nimport { other } from "other-lib";\n${bundle}\n` +
                `const value = make.${read}();`
        },
        dependency: {
            'index.js': readerPackage,
            '../other-lib/package.json': '{"type":"module","exports":"./index.js"}',
            '../other-lib/index.js': otherPackage
        },
        entry: 'index.js',
        select: topLevelValue
    });
}

const writingFunction = 'export const other = { reset() { globalThis.__colorConfig = { mode: 2 }; }, ' +
    'compute() { return compute(); } };';
const evaluatingFunction =
    'export const other = { run(code) { return eval(code); }, compute() { return compute(); } };';
const initializingPackage = 'globalThis.__otherConfig = {};\nexport const other = { compute() { return compute(); } };';
const processWritingFunction = 'export const other = { exit() { process.exitCode = compute(); } };';
const quietPackage = 'export const other = { compute() { return compute(); } };';

suite('global object trust', function () {
    for (
        const [ name, bundle, otherPackage, expected ] of [
            [ 'another package only declares a writing function', '', writingFunction, evaluated(1) ],
            [ 'load-time code calls a writing function', 'other.reset();', writingFunction, undefined ],
            [ 'another package only declares an evaluating function', '', evaluatingFunction, evaluated(1) ],
            [ 'load-time code calls an evaluating function', 'other.run("1");', evaluatingFunction, undefined ],
            [
                'another package writes a global while it initializes',
                'other.compute();',
                initializingPackage,
                evaluated(1)
            ],
            [
                'load-time code calls an unknown function of a quiet package',
                'other.compute();',
                quietPackage,
                evaluated(1)
            ],
            [ 'the bundle writes a local object', 'const local = {};\nlocal.flag = 1;', quietPackage, evaluated(1) ],
            [ 'the bundle replaces a built-in global', 'globalThis.Symbol = 1;', quietPackage, evaluated(1) ],
            [ 'the bundle writes a member of the host process', 'process.exitCode = 1;', quietPackage, evaluated(1) ],
            [ 'the bundle writes a nested process member', 'process.env.MODE = "a";', quietPackage, evaluated(1) ],
            [
                'load-time code calls a function that writes a process member',
                'other.exit();',
                processWritingFunction,
                evaluated(1)
            ],
            [ 'the bundle replaces the host process', 'globalThis.process = compute();', quietPackage, undefined ],
            [ 'the bundle writes through a global object alias', 'top.__colorConfig = {};', quietPackage, undefined ],
            [ 'the bundle writes a computed global', 'globalThis[compute()] = 1;', quietPackage, undefined ],
            [ 'the bundle writes a named global', 'globalThis.__colorConfig = { mode: 3 };', quietPackage, undefined ]
        ] as const
    ) {
        test(`decides whether to trust the global object when ${name}`, function () {
            assert.deepStrictEqual(readValue(bundle, otherPackage, 'mode'), expected);
        });
    }

    test('reads a built-in global only while the bundle leaves it intact', function () {
        assert.deepStrictEqual(
            [ readValue('', quietPackage, 'symbol'), readValue('globalThis.Symbol = 1;', quietPackage, 'symbol') ],
            [ evaluated('function'), undefined ]
        );
    });
});
