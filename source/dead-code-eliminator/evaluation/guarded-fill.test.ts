import assert from 'node:assert';
import { suite, test } from 'mocha';
import { valueWithPackage } from '../../test-libraries/package-evaluation-fixtures.ts';
import { evaluated } from './primitive-value.ts';

type FillParts = {
    readonly guard: string;
    readonly fill: string;
    readonly extra: string;
};

const standardFill: FillParts = {
    guard: 'const target = Object.getPrototypeOf(inst);\nif (!initialized.has(target)) {\ninitialized.add(target);',
    fill: 'Object.defineProperty(target, "read", { value() { return this.value; } });\n}',
    extra: ''
};

function packageWith(parts: FillParts): string {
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
        'types.js': 'export {};',
        'types.d.ts': 'export declare const key: "prototype";',
        '../other-lib/package.json': '{"type":"module","exports":"./index.js"}',
        '../other-lib/index.js': 'function Foreign() {}\nexport const foreign = Foreign.prototype;'
    });
}

suite('guarded fills', function () {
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
                { ...standardFill, extra: 'import "other-lib";' }
            ],
            [
                'a prototype literal in a declaration file',
                { ...standardFill, extra: 'import "./types.js";' }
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
});
