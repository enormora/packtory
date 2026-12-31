import assert from 'node:assert';
import { suite, test } from 'mocha';
import { createProject } from '../../test-libraries/typescript-project.ts';
import { dataSlot } from './abstract-value.ts';
import { createOrdinaryRecord } from './allocated-record.ts';
import type { GlobalObjectWriters } from './global-object.ts';
import { globalObjectWriters } from './global-object-trust.ts';

const bundlePath = '/project/source/index.js';
const packagePath = '/project/node_modules/color-lib/index.js';
const emptyGlobalObject = createOrdinaryRecord({}, 'global');

function writersIn(filePath: string, content: string): GlobalObjectWriters {
    const project = createProject({ withFiles: [ { filePath, content } ] });
    return globalObjectWriters(project.getSourceFiles(), emptyGlobalObject);
}

suite('global object trust', function () {
    for (
        const [ content, expected ] of [
            [ 'export {};', false ],
            [ 'const local = {};\nlocal.flag = 1;', false ],
            [ 'globalThis.Symbol = 1;', false ],
            [ 'globalThis.config = 1;', true ],
            [ 'globalThis.Symbol = 1;\nglobalThis.config = 1;', true ],
            [ 'globalThis[compute()] = 1;', true ],
            [ 'process.exitCode = 1;', false ],
            [ 'process.env.MODE = "a";', false ],
            [ 'globalThis.process = compute();', true ],
            [ 'top.config = {};', true ],
            [ 'export function setup() { globalThis.config = 1; }', true ]
        ] as const
    ) {
        test(`${expected ? 'reports' : 'reports no'} global writes of a bundle with ${content}`, function () {
            assert.strictEqual(writersIn(bundlePath, content).bundleWritesGlobals, expected);
        });
    }

    for (
        const [ content, expected ] of [
            [ 'export {};', [] ],
            [ 'globalThis.config = 1;', [] ],
            [ 'export function reset() { globalThis.Symbol = 1; }', [] ],
            [ 'export function exit() { process.exitCode = compute(); }', [] ],
            [ 'export function reset() { globalThis.config = 1; }', [ '/project/node_modules/color-lib' ] ],
            [ 'export const reset = () => { globalThis.config = 1; };', [ '/project/node_modules/color-lib' ] ],
            [ 'export function run(code) { return eval(code); }', [ '/project/node_modules/color-lib' ] ]
        ] as const
    ) {
        test(`lists ${expected.length} writing packages for a package with ${content}`, function () {
            assert.deepStrictEqual(writersIn(packagePath, content).packageRoots, expected);
        });
    }

    for (const name of [ 'global', 'self', 'window' ]) {
        test(`reports global writes through ${name} when the bundle declares its type`, function () {
            const project = createProject({
                withFiles: [
                    { filePath: '/project/source/environment.d.ts', content: `declare var ${name}: any;` },
                    { filePath: bundlePath, content: `${name}["config"] = 1;\nexport {};` }
                ]
            });
            const { bundleWritesGlobals } = globalObjectWriters(project.getSourceFiles(), emptyGlobalObject);
            assert.strictEqual(bundleWritesGlobals, true);
        });
    }

    test('does not count the global writes of a package as writes of the bundle', function () {
        assert.strictEqual(writersIn(packagePath, 'globalThis.config = 1;').bundleWritesGlobals, false);
    });

    test('does not count the global writes of the bundle as writes of a package', function () {
        const content = 'export function setup() { globalThis.config = 1; }';
        assert.deepStrictEqual(writersIn(bundlePath, content).packageRoots, []);
    });

    test('lists a package with several writing modules once', function () {
        const content = 'export function reset() { globalThis.config = 1; }';
        const project = createProject({
            withFiles: [
                { filePath: packagePath, content },
                { filePath: '/project/node_modules/color-lib/other.js', content }
            ]
        });
        assert.deepStrictEqual(
            globalObjectWriters(project.getSourceFiles(), emptyGlobalObject).packageRoots,
            [ '/project/node_modules/color-lib' ]
        );
    });

    test('finds writers among all files of the project of a source', function () {
        const project = createProject({
            withFiles: [
                { filePath: bundlePath, content: 'export {};' },
                { filePath: '/project/source/setup.js', content: 'globalThis.config = 1;' }
            ]
        });
        const { bundleWritesGlobals } = globalObjectWriters(
            [ project.getSourceFileOrThrow(bundlePath) ],
            emptyGlobalObject
        );
        assert.strictEqual(bundleWritesGlobals, true);
    });

    test('counts a write to a process that a package installed', function () {
        const project = createProject({ withFiles: [ { filePath: bundlePath, content: 'process.mode = 2;' } ] });
        const globalObject = createOrdinaryRecord({}, 'global');
        globalObject.defineSlot('process', dataSlot({ value: 1 }));
        assert.strictEqual(globalObjectWriters(project.getSourceFiles(), globalObject).bundleWritesGlobals, true);
    });
});
