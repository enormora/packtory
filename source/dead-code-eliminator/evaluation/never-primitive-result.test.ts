import assert from 'node:assert';
import { suite, test } from 'mocha';
import { SyntaxKind } from 'ts-morph';
import { createPackageBundle, type PackageFiles } from '../../test-libraries/package-evaluation-fixtures.ts';
import { callNeverReturnsPrimitive } from './never-primitive-result.ts';

type CallCase = readonly [name: string, bundle: string, dependency: PackageFiles];

function provesCall(bundle: string, dependency: PackageFiles): boolean {
    const source = createPackageBundle({
        analyzed: 'all',
        bundle: { 'index.js': `${bundle}\nexport {};`, 'local.js': 'export function make() { return {}; }' },
        dependency,
        entry: 'index.js'
    });
    const call = source
        .getVariableDeclarationOrThrow('value')
        .getInitializerIfKindOrThrow(SyntaxKind.CallExpression);
    return callNeverReturnsPrimitive(call);
}

function makeReturning(returned: string): PackageFiles {
    return { 'index.js': `export function make(flag) { return ${returned}; }` };
}

const namespaceCall = 'import * as lib from "color-lib";\nconst value = lib.make(true);';

const proven: readonly CallCase[] = [
    [ 'constructions', namespaceCall, makeReturning('new Map()') ],
    [ 'object literals', namespaceCall, makeReturning('{ flag }') ],
    [ 'array literals', namespaceCall, makeReturning('[ flag ]') ],
    [ 'function expressions', namespaceCall, makeReturning('function () {}') ],
    [ 'arrow functions', namespaceCall, makeReturning('() => flag') ],
    [ 'class expressions', namespaceCall, makeReturning('class {}') ],
    [ 'regular expressions', namespaceCall, makeReturning('/flag/') ],
    [ 'conditionals of objects', namespaceCall, makeReturning('flag ? {} : []') ],
    [ 'parenthesized objects', namespaceCall, makeReturning('({})') ],
    [ 'named imports', 'import { make } from "color-lib";\nconst value = make();', makeReturning('{}') ],
    [ 'namespace re-exports', 'import * as lib from "color-lib";\nconst value = lib.nested.make();', {
        'index.js': 'export * as nested from "./a.js";',
        'a.js': 'export function make() { return {}; }'
    } ],
    [ 'constant arrow functions', namespaceCall, { 'index.js': 'export const make = (flag) => ({ flag });' } ],
    [ 'constant function expressions', namespaceCall, {
        'index.js': 'export const make = function () { return []; };'
    } ],
    [ 'async functions', namespaceCall, { 'index.js': 'export async function make() { return 1; }' } ],
    [ 'async arrow functions', namespaceCall, { 'index.js': 'export const make = async () => 1;' } ],
    [ 'generators', namespaceCall, { 'index.js': 'export function* make() { return 1; }' } ],
    [ 'calls of local package functions', namespaceCall, {
        'index.js': 'function build() { return {}; }\nexport function make() { return build(); }'
    } ],
    [ 'calls through namespaces within the package', namespaceCall, {
        'index.js': 'import * as core from "./core.js";\nexport function make() { return core.build(); }',
        'core.js': 'export function build() { return new Set(); }'
    } ],
    [ 'bodies that end in a throw', namespaceCall, {
        'index.js': 'export function make(flag) { if (flag) { return {}; } throw new Error(); }'
    } ],
    [ 'nested functions that return primitives', namespaceCall, {
        'index.js': 'export function make() { const inner = () => { return 1; }; return { inner }; }'
    } ]
];

const unproven: readonly CallCase[] = [
    [ 'primitives', namespaceCall, makeReturning('1') ],
    [ 'conditionals with a primitive', namespaceCall, makeReturning('flag ? {} : 1') ],
    [ 'parameters', namespaceCall, makeReturning('flag') ],
    [ 'calls of parameters', namespaceCall, makeReturning('flag()') ],
    [ 'method calls', namespaceCall, makeReturning('this.build()') ],
    [ 'bare returns', namespaceCall, { 'index.js': 'export function make() { if (true) { return {}; } return; }' } ],
    [ 'bodies that fall through', namespaceCall, {
        'index.js': 'export function make(flag) { if (flag) { return {}; } }'
    } ],
    [ 'empty bodies', namespaceCall, { 'index.js': 'export function make() {}' } ],
    [ 'reassigned functions', namespaceCall, {
        'index.js': 'export function make() { return {}; }\nmake = () => 1;'
    } ],
    [ 'variable arrow functions', namespaceCall, { 'index.js': 'export let make = () => ({});' } ],
    [ 'constants that are not functions', namespaceCall, { 'index.js': 'export const make = {};' } ],
    [ 'classes', namespaceCall, { 'index.js': 'export class make {}' } ],
    [ 'cyclic calls', namespaceCall, {
        'index.js': 'function build() { return make(); }\nexport function make() { return build(); }'
    } ],
    [ 'namespace objects', 'import * as lib from "color-lib";\nconst value = lib();', makeReturning('{}') ],
    [
        'members of functions',
        'import * as lib from "color-lib";\nconst value = lib.make.call();',
        makeReturning('{}')
    ],
    [ 'unresolvable modules', 'import * as lib from "missing-lib";\nconst value = lib.make();', makeReturning('{}') ],
    [ 'bundle modules', 'import * as lib from "./local.js";\nconst value = lib.make();', {
        ...makeReturning('{}'),
        '/project/package.json': '{"type":"module"}'
    } ],
    [ 'functions of the bundle', 'function make() { return {}; }\nconst value = make();', makeReturning('{}') ],
    [ 'calls of results', 'import * as lib from "color-lib";\nconst value = lib.make()();', makeReturning('{}') ]
];

suite('never primitive results', function () {
    for (const [ name, bundle, dependency ] of proven) {
        test(`proves package calls that return ${name}`, function () {
            assert.strictEqual(provesCall(bundle, dependency), true);
        });
    }

    for (const [ name, bundle, dependency ] of unproven) {
        test(`does not prove package calls that return or resolve to ${name}`, function () {
            assert.strictEqual(provesCall(bundle, dependency), false);
        });
    }

    test('keeps proving a function across repeated calls', function () {
        const source = createPackageBundle({
            analyzed: 'all',
            bundle: { 'index.js': 'import * as lib from "color-lib";\nconst value = [ lib.make(), lib.make() ];' },
            dependency: makeReturning('{}'),
            entry: 'index.js'
        });
        const calls = source.getDescendantsOfKind(SyntaxKind.CallExpression);

        assert.deepStrictEqual(calls.map(callNeverReturnsPrimitive), [ true, true ]);
    });
});
