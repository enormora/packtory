import assert from 'node:assert';
import { suite, test } from 'mocha';
import type { Except } from 'type-fest';
import { valueWithPackage, type PackageFiles } from '../../../source/test-libraries/package-evaluation-fixtures.ts';
import { evaluated } from '../../../source/dead-code-eliminator/evaluation/primitive-value.ts';

type FillParts = {
    readonly guard: string;
    readonly fill: string;
    readonly extra: string;
    readonly files: PackageFiles;
};

const standardFill: FillParts = {
    guard: 'const target = Object.getPrototypeOf(inst);\nif (!initialized.has(target)) {\ninitialized.add(target);',
    fill: 'Object.defineProperty(target, "read", { value() { return this.value; } });\n}',
    extra: '',
    files: {}
};

function packageWith(parts: Except<FillParts, 'files'>): string {
    return [
        'const initialized = new WeakSet();',
        'function Thing(value) { init(this, value); }',
        'function init(inst, value) {',
        'inst.value = value;',
        parts.guard,
        parts.fill,
        '}',
        'export function make(value) { return new Thing(value); }',
        parts.extra
    ]
        .join('\n');
}

function filledValue(parts: FillParts, bundle: string): unknown {
    return valueWithPackage('all', `import { make } from "color-lib";\n${bundle}\nconst value = make(1).read();`, {
        'index.js': packageWith(parts),
        ...parts.files
    });
}

function lazyPackage(install: string, extra: string): string {
    return [
        'const initialized = new WeakSet();',
        'const internalsProto = {};',
        'function Internals() {}',
        'Internals.prototype = internalsProto;',
        'let installing;',
        'function Thing(value) { init(this, value); }',
        'function init(inst, value) {',
        'inst.value = value;',
        'inst.internals = new Internals();',
        'const target = Object.getPrototypeOf(inst);',
        'if (!initialized.has(target)) {',
        'initialized.add(target);',
        'Object.defineProperty(target, "read", { value() { return this.value + this.internals.size; } });',
        '}',
        install,
        '}',
        'export function make(value) { return new Thing(value); }',
        extra
    ]
        .join('\n');
}

suite('guarded fill evaluation', function () {
    for (
        const [ name, parts ] of [
            [ 'a guarded prototype fill', standardFill ],
            [
                'a prototype read through an instance constructor elsewhere',
                {
                    ...standardFill,
                    extra:
                        'export function plain(o) { const ctor = o.constructor; return [ ctor.prototype, o.constructor.prototype ]; }'
                }
            ],
            [
                'a built-in prototype read elsewhere',
                { ...standardFill, extra: 'export const own = (o) => Object.prototype.hasOwnProperty.call(o, "a");' }
            ],
            [ 'a prototype write elsewhere', { ...standardFill, extra: 'function Other() {}\nOther.prototype = {};' } ],
            [
                'a prototype read inside the filling function',
                { ...standardFill, guard: standardFill.guard.replace('Object.getPrototypeOf(inst)', 'Thing.prototype') }
            ],
            [
                'a prototype read in an outer block of the filling function',
                {
                    ...standardFill,
                    guard: 'const target = Thing.prototype;\nif (target) {\nif (!initialized.has(target)) {\n' +
                        'initialized.add(target);',
                    fill: `${standardFill.fill}\n}`
                }
            ],
            [
                'a prototype read in another package',
                {
                    ...standardFill,
                    extra: 'import "other-lib";',
                    files: {
                        '../other-lib/package.json': '{"type":"module","exports":"./index.js"}',
                        '../other-lib/index.js': 'function Foreign() {}\nexport const foreign = Foreign.prototype;'
                    }
                }
            ],
            [
                'a prototype literal in a declaration file',
                {
                    ...standardFill,
                    extra: 'import "./types.js";',
                    files: {
                        'types.js': 'export {};',
                        'types.d.ts': 'export declare const key: "prototype";'
                    }
                }
            ],
            [
                'an enumeration of the prototype before a non-enumerable fill',
                { ...standardFill, guard: `for (const key in Object.getPrototypeOf(inst)) {}\n${standardFill.guard}` }
            ],
            [
                'a truthiness test of the guard collection',
                { ...standardFill, guard: `if (initialized) {}\n${standardFill.guard}` }
            ]
        ] as const
    ) {
        test(`accepts ${name}`, function () {
            assert.deepStrictEqual(filledValue(parts, ''), evaluated(1));
        });
    }

    for (
        const [ name, parts ] of [
            [
                'an unguarded fill',
                { ...standardFill, guard: 'const target = Object.getPrototypeOf(inst);\n{', fill: standardFill.fill }
            ],
            [
                'an exported guard collection',
                { ...standardFill, extra: 'export { initialized };' }
            ],
            [
                'a guard collection that escapes',
                { ...standardFill, extra: 'export const escaped = () => initialized;' }
            ],
            [
                'a prototype read elsewhere in the package',
                { ...standardFill, extra: 'export const proto = () => Thing.prototype;' }
            ],
            [
                'a prototype key literal elsewhere in the package',
                { ...standardFill, extra: 'export const key = "prototype";' }
            ],
            [
                'a prototype key literal without names in the package',
                { ...standardFill, extra: 'export const keys = [ "prototype" ];' }
            ],
            [
                'a slot read before the fill writes it',
                { ...standardFill, guard: `const early = inst.read;\n${standardFill.guard}` }
            ],
            [
                'a fill that overwrites an existing slot',
                { ...standardFill, extra: 'Thing.prototype.read = function () { return 2; };' }
            ],
            [
                'a guard key that is not constant',
                { ...standardFill, guard: standardFill.guard.replace('const target', 'let target') }
            ],
            [
                'a membership test of another key',
                {
                    ...standardFill,
                    guard: 'const target = Object.getPrototypeOf(inst);\nconst other = {};\n' +
                        'if (!initialized.has(other)) {\ninitialized.add(target);'
                }
            ],
            [
                'an addition in the else branch',
                {
                    ...standardFill,
                    guard: 'const target = Object.getPrototypeOf(inst);\nif (initialized.has(target)) {} else {\n' +
                        'initialized.add(target);'
                }
            ],
            [
                'a membership test that is not negated',
                {
                    ...standardFill,
                    guard: 'const target = Object.getPrototypeOf(inst);\nif (initialized.has(target) === false) {\n' +
                        'initialized.add(target);'
                }
            ],
            [
                'an enumeration of the prototype before an enumerable fill',
                {
                    ...standardFill,
                    guard: `for (const key in Object.getPrototypeOf(inst)) {}\n${standardFill.guard}`,
                    fill: standardFill.fill.replace('{ value()', '{ enumerable: true, value()')
                }
            ],
            [
                'a guard collection whose size is read',
                { ...standardFill, extra: 'export const size = () => initialized.size;' }
            ],
            [
                'a guard collection whose membership test escapes uncalled',
                {
                    ...standardFill,
                    extra: 'const sink = new Set();\nexport const leak = () => sink.add(initialized.has);'
                }
            ],
            [
                'an unguarded entry next to a guarded fill',
                { ...standardFill, fill: `${standardFill.fill}\nseen.add(value);`, extra: 'const seen = new Set();' }
            ],
            [
                'a guard collection called directly',
                { ...standardFill, extra: 'export const call = () => (initialized)(1);' }
            ],
            [
                'a guard collection whose entries are deleted',
                { ...standardFill, extra: 'export const forget = (key) => initialized.delete(key);' }
            ],
            [
                'a guard behind another unary operator',
                {
                    ...standardFill,
                    guard: 'const target = Object.getPrototypeOf(inst);\nif (~initialized.has(target)) {\n' +
                        'initialized.add(target);'
                }
            ],
            [
                'a prototype read on the right side of an assignment',
                { ...standardFill, extra: 'let held;\nexport const hold = () => { held = Thing.prototype; };' }
            ],
            [
                'a prototype read by a logical assignment',
                { ...standardFill, extra: 'export const fill = () => { Thing.prototype ??= {}; };' }
            ],
            [
                'a prototype read through a property other than constructor',
                { ...standardFill, extra: 'export const proto = (o) => o.factory.prototype;' }
            ],
            [
                'a prototype read through a binding of another property',
                {
                    ...standardFill,
                    extra: 'export const proto = (o) => { const factory = o.factory; return factory.prototype; };'
                }
            ],
            [
                'a negated call of a plain function',
                {
                    ...standardFill,
                    guard:
                        'const target = Object.getPrototypeOf(inst);\nif (!isDone(target)) {\ninitialized.add(target);',
                    extra: 'function isDone() { return false; }'
                }
            ],
            [
                'a negated condition that is not a membership test',
                {
                    ...standardFill,
                    guard: 'const target = Object.getPrototypeOf(inst);\nconst done = false;\nif (!done) {\n' +
                        'initialized.add(target);'
                }
            ],
            [
                'a changed binding',
                { ...standardFill, fill: `${standardFill.fill}\ncount += 1;`, extra: 'let count = 0;' }
            ],
            [
                'a guard at module level',
                {
                    ...standardFill,
                    guard: 'const target = Object.getPrototypeOf(inst);\nObject.defineProperty(target, "read", ' +
                        '{ value() { return this.value; } });\ninitialized.add(target);\n{',
                    fill: '}',
                    extra: 'const shared = {};\nif (!initialized.has(shared)) { initialized.add(shared); }'
                }
            ]
        ] as const
    ) {
        test(`rejects ${name}`, function () {
            assert.strictEqual(filledValue(parts, ''), undefined);
        });
    }

    for (
        const [ name, bundle, expected ] of [
            [
                'a bundle prototype read of a local function',
                'function Local() {}\nconst proto = Local.prototype;',
                evaluated(1)
            ],
            [
                'a bundle literal read of a local function',
                'function Local() {}\nconst proto = Local["prototype"];',
                evaluated(1)
            ],
            [
                'a bundle prototype read of a package export',
                'import { Thing } from "color-lib";\nconst proto = Thing.prototype;',
                undefined
            ],
            [
                'a bundle literal read of a package export',
                'import { Thing } from "color-lib";\nconst proto = Reflect.get(Thing, "prototype");',
                undefined
            ]
        ] as const
    ) {
        test(`decides whether ${name} keeps the fill unobservable`, function () {
            assert.deepStrictEqual(filledValue({ ...standardFill, extra: 'export { Thing };' }, bundle), expected);
        });
    }

    suite('lazy installs', function () {
        const presenceInstall = 'const proto = Object.getPrototypeOf(inst.internals);\n' +
            'if (!("size" in proto)) { Object.defineProperty(proto, "size", { get() { return 1; } }); }';
        const trackedInstall = 'const proto = Object.getPrototypeOf(inst.internals);\n' +
            'if ("size" in proto && installing !== inst.internals) { return; }\ninstalling = inst.internals;\n' +
            'Object.defineProperty(proto, "size", { get() { return 1; } });';

        for (
            const [ name, install, extra, expected ] of [
                [ 'a presence-guarded install on an installed prototype', presenceInstall, '', evaluated(2) ],
                [ 'an install tracked by a binding compared by identity', trackedInstall, '', evaluated(2) ],
                [
                    'an install tracked by a binding that is compared for identity elsewhere',
                    trackedInstall,
                    'export const same = (other) => installing === other;\nexport const reset = () => { installing = undefined; };',
                    evaluated(2)
                ],
                [
                    'an install tracked by a binding that is compared loosely',
                    trackedInstall,
                    'export const loose = (other) => installing == other;',
                    undefined
                ],
                [
                    'an install tracked by a binding that is copied',
                    trackedInstall,
                    'export const copy = () => { let held; held = installing; return held; };',
                    undefined
                ],
                [
                    'an install tracked by a binding that is assigned logically',
                    trackedInstall,
                    'export const reset = () => { installing ||= null; };',
                    undefined
                ],
                [
                    'an install tracked by a binding that is tested for truthiness',
                    trackedInstall,
                    'export const busy = () => installing ? 1 : 0;',
                    undefined
                ],
                [
                    'an install that stores a primitive in the tracking binding',
                    trackedInstall.replace('installing = inst.internals;', 'installing = 1;'),
                    '',
                    undefined
                ],
                [
                    'an install on an object that is not installed as a prototype',
                    'const proto = shared;\n' +
                    'if (!("size" in proto)) { Object.defineProperty(proto, "size", { value: 1 }); }',
                    'const shared = {};',
                    undefined
                ],
                [
                    'an install on an object stored in another slot of a function',
                    'const proto = shared;\n' +
                    'if (!("size" in proto)) { Object.defineProperty(proto, "size", { value: 1 }); }',
                    'const shared = {};\nfunction Holder() {}\nHolder.registry = shared;',
                    undefined
                ],
                [
                    'an install on an object stored as the prototype key of a plain object',
                    'const proto = shared;\n' +
                    'if (!("size" in proto)) { Object.defineProperty(proto, "size", { value: 1 }); }',
                    'const shared = {};\nconst holder = {};\nholder.prototype = shared;',
                    undefined
                ],
                [
                    'an install after reading the installed key',
                    `const early = Object.getPrototypeOf(inst.internals).size;\n${presenceInstall}`,
                    '',
                    undefined
                ]
            ] as const
        ) {
            test(`decides whether ${name} stays unobservable`, function () {
                assert.deepStrictEqual(
                    valueWithPackage('all', 'import { make } from "color-lib";\nconst value = make(1).read();', {
                        'index.js': lazyPackage(install, extra)
                    }),
                    expected
                );
            });
        }

        test('rejects a presence-guarded install without any guarded fill', function () {
            const content = [
                'const internalsProto = {};',
                'function Internals() {}',
                'Internals.prototype = internalsProto;',
                'export function make() {',
                'const internals = new Internals();',
                'const proto = Object.getPrototypeOf(internals);',
                'if (!("size" in proto)) { Object.defineProperty(proto, "size", { get() { return 1; } }); }',
                'return internals.size;',
                '}'
            ]
                .join('\n');
            assert.strictEqual(
                valueWithPackage('all', 'import { make } from "color-lib";\nconst value = make();', {
                    'index.js': content
                }),
                undefined
            );
        });
    });

    suite('fill targets', function () {
        for (
            const [ target, expected ] of [
                [ 'Object.getPrototypeOf(inst)', evaluated(1) ],
                [ 'registry', undefined ]
            ] as const
        ) {
            for (
                const registry of [
                    '{}',
                    '{ constructor: 1 }',
                    '{ constructor: () => 1 }',
                    '{ constructor: Thing }',
                    '{ get constructor() { return Thing; } }'
                ]
            ) {
                test(`decides whether filling ${target} next to registry ${registry} stays unobservable`, function () {
                    const parts = {
                        guard: `const target = ${target};\nif (!initialized.has(target)) {\ninitialized.add(target);`,
                        fill: 'Object.defineProperty(target, "extra", { value: 1 });\n}',
                        extra: `const registry = ${registry};`
                    };
                    assert.deepStrictEqual(
                        valueWithPackage('all', 'import { make } from "color-lib";\nconst value = make(1).value;', {
                            'index.js': packageWith(parts)
                        }),
                        expected
                    );
                });
            }
        }

        test('accepts fills from two packages that read their prototypes inside their guards', function () {
            const reading = {
                ...standardFill,
                guard: standardFill.guard.replace('Object.getPrototypeOf(inst)', 'Thing.prototype')
            };
            const value = valueWithPackage(
                'all',
                [
                    'import { make } from "color-lib";',
                    'import { makeOther } from "other-lib";',
                    'const value = make(1).read() + makeOther(1).read();'
                ]
                    .join('\n'),
                {
                    'index.js': packageWith(reading),
                    '../other-lib/package.json': '{"type":"module","exports":"./index.js"}',
                    '../other-lib/index.js': packageWith(reading).replace(
                        'export function make(',
                        'export function makeOther('
                    )
                }
            );
            assert.deepStrictEqual(value, evaluated(2));
        });

        test('rejects fills from two packages when only the second exposes its prototype', function () {
            const second = packageWith({ ...standardFill, extra: 'export const proto = () => Thing.prototype;' })
                .replace('export function make(', 'export function makeOther(');
            const value = valueWithPackage(
                'all',
                [
                    'import { make } from "color-lib";',
                    'import { makeOther } from "other-lib";',
                    'const value = make(1).read() + makeOther(1).read();'
                ]
                    .join('\n'),
                {
                    'index.js': packageWith(standardFill),
                    '../other-lib/package.json': '{"type":"module","exports":"./index.js"}',
                    '../other-lib/index.js': second
                }
            );
            assert.strictEqual(value, undefined);
        });
    });
});
