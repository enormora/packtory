import assert from 'node:assert';
import { suite, test } from 'mocha';
import type { FunctionDeclaration } from 'ts-morph';
import { createProject } from '../../test-libraries/typescript-project.ts';
import { prototypesStayPrivate } from './prototype-exposure.ts';

type PackageSetup = { readonly extra: string; readonly files: Readonly<Record<string, string>>; };

function fillingPackage(extra: string): string {
    return `export function Thing() {}\nfunction init() { return Thing.prototype; }\n${extra}`;
}

function fillingScopes(setup: PackageSetup): readonly FunctionDeclaration[] {
    const project = createProject({
        withFiles: [
            { filePath: '/project/node_modules/color-lib/package.json', content: '{"type":"module"}' },
            { filePath: '/project/node_modules/color-lib/index.js', content: fillingPackage(setup.extra) },
            ...Object.entries(setup.files).map(function ([ name, content ]) {
                return { filePath: `/project/${name}`, content };
            })
        ]
    });
    return project.getSourceFiles().flatMap(function (source) {
        return source.getFunctions().filter(function (declaration) {
            return declaration.getName() === 'init';
        });
    });
}

suite('prototype exposure', function () {
    test('proves nothing without a filling function', function () {
        assert.strictEqual(prototypesStayPrivate([]), false);
    });

    for (
        const [ name, extra ] of [
            [ 'a read inside the filling function', '' ],
            [ 'a read through an instance constructor', 'export const proto = (o) => o.constructor.prototype;' ],
            [
                'a read through a binding of an instance constructor',
                'export const proto = (o) => { const ctor = o.constructor; return ctor.prototype; };'
            ],
            [ 'a read of a built-in prototype', 'export const own = Object.prototype;' ],
            [ 'a prototype replacement', 'Thing.prototype = {};' ],
            [ 'a read of another property', 'export const name = Thing.name;' ],
            [ 'another string', 'export const key = "constructor";' ]
        ] as const
    ) {
        test(`keeps prototypes private despite ${name}`, function () {
            assert.strictEqual(prototypesStayPrivate(fillingScopes({ extra, files: {} })), true);
        });
    }

    for (
        const [ name, extra ] of [
            [ 'a read elsewhere in the package', 'export const proto = () => Thing.prototype;' ],
            [ 'a key literal', 'export const key = "prototype";' ],
            [ 'a key literal without names', 'export const keys = [ "prototype" ];' ],
            [ 'a read on the right side of an assignment', 'let held;\nheld = Thing.prototype;' ],
            [ 'a logical assignment', 'Thing.prototype ??= {};' ],
            [ 'a read through another property', 'export const proto = (o) => o.factory.prototype;' ],
            [
                'a read through a binding of another property',
                'export const proto = (o) => { const factory = o.factory; return factory.prototype; };'
            ],
            [ 'a private read next to an exposed one', 'function other() { return Thing.prototype; }' ]
        ] as const
    ) {
        test(`finds prototypes exposed by ${name}`, function () {
            assert.strictEqual(prototypesStayPrivate(fillingScopes({ extra, files: {} })), false);
        });
    }

    for (
        const [ name, path, content, expected ] of [
            [
                'a read in another package',
                'node_modules/other-lib/index.js',
                'function Foreign() {}\nexport const foreign = Foreign.prototype;',
                true
            ],
            [
                'a key literal in a declaration file',
                'node_modules/color-lib/types.d.ts',
                'export declare const key: "prototype";',
                true
            ],
            [
                'a read in another module of the package',
                'node_modules/color-lib/other.js',
                'import { Thing } from "./index.js";\nexport const proto = Thing.prototype;',
                false
            ],
            [
                'a bundle read of a local function',
                'source/index.js',
                'function Local() {}\nexport const proto = Local.prototype;',
                true
            ],
            [
                'a bundle key literal for a local function',
                'source/index.js',
                'function Local() {}\nexport const proto = Local["prototype"];',
                true
            ],
            [
                'a bundle read of a package export',
                'source/index.js',
                'import { Thing } from "../node_modules/color-lib/index.js";\nexport const proto = Thing.prototype;',
                false
            ],
            [
                'a bundle key literal for a package export',
                'source/index.js',
                'import { Thing } from "../node_modules/color-lib/index.js";\nReflect.get(Thing, "prototype");',
                false
            ]
        ] as const
    ) {
        test(`decides whether ${name} keeps prototypes private`, function () {
            assert.strictEqual(
                prototypesStayPrivate(fillingScopes({ extra: '', files: { [path]: content } })),
                expected
            );
        });
    }

    for (
        const [ name, extra, expected ] of [
            [ 'accepts two packages that read their prototypes in their own filling functions', '', true ],
            [
                'rejects two packages when only the second exposes its prototype',
                'export const proto = Thing.prototype;',
                false
            ]
        ] as const
    ) {
        test(name, function () {
            const files = { 'node_modules/other-lib/index.js': fillingPackage(extra) };
            assert.strictEqual(prototypesStayPrivate(fillingScopes({ extra: '', files })), expected);
        });
    }

    test('accepts a read inside another filling function of the package', function () {
        const files = {
            'node_modules/color-lib/other.js':
                'import { Thing } from "./index.js";\nfunction init() { return Thing.prototype; }'
        };
        assert.strictEqual(prototypesStayPrivate(fillingScopes({ extra: '', files })), true);
    });
});
