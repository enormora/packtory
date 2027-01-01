import assert from 'node:assert';
import { suite, test } from 'mocha';
import { functionBodyValue } from '../../test-libraries/function-body-evaluation.ts';
import { createBoundedEvaluationContext } from '../../test-libraries/bounded-evaluation-context.ts';
import { valueWithPackage } from '../../test-libraries/package-evaluation-fixtures.ts';
import { createProject } from '../../test-libraries/typescript-project.ts';
import { collectionFunctions } from './collection-method-call.ts';
import { createCollectionRecord } from './object-model.ts';
import { evaluated, type EvaluatedValue } from './primitive-value.ts';
import { createReadOnlyJournal } from './state-journal.ts';

const persistent = {};

function runValue(body: string): EvaluatedValue | undefined {
    const prelude = 'const captured = (() => { const state = new Set(); return () => state; })();';
    return functionBodyValue(prelude, `const shared = captured(); ${body}`);
}

suite('collection methods', function () {
    for (
        const [ body, expected ] of [
            [ 'const set = new Set(); set.add("a"); return set.has("a");', true ],
            [ 'const set = new Set(); return set.has("a");', false ],
            [ 'const set = new Set(); return set.add("a") === set;', true ],
            [ 'const set = new Set(); set.add("a"); return set.delete("a");', true ],
            [ 'const set = new Set(); set.add("a"); set.delete("a"); return set.has("a");', false ],
            [ 'const set = new Set(); return set.delete("a");', false ],
            [ 'const set = new Set(); set.add(-0); return set.has(0);', true ],
            [ 'const set = new Set(); set.add(1); return set.has("1");', false ],
            [ 'const set = new Set(undefined); return set.has(1);', false ],
            [ 'const set = new Set(null); return set.has(1);', false ],
            [ 'const map = new Map(); map.set("a", 1); return map.get("a");', 1 ],
            [ 'const map = new Map(); map.set("a", 1); map.set("a", 2); return map.get("a");', 2 ],
            [ 'const map = new Map(); return map.get("a");', undefined ],
            [ 'const map = new Map(); return map.set("a", 1) === map;', true ],
            [ 'const map = new Map(); map.set("a"); return map.has("a");', true ],
            [ 'const map = new Map(); map.set("a", 1); map.delete("a"); return map.has("a");', false ],
            [ 'const key = {}; const set = new WeakSet(); set.add(key); return set.has(key);', true ],
            [ 'const set = new WeakSet(); set.add({}); return set.has({});', false ],
            [ 'const key = {}; const set = new WeakSet(); set.add(key); set.delete(key); return set.has(key);', false ],
            [ 'const key = () => 1; const map = new WeakMap(); map.set(key, 2); return map.get(key);', 2 ],
            [ 'class Key {} const map = new WeakMap(); map.set(Key, 3); return map.has(Key);', true ],
            [ 'return typeof new Set();', 'object' ],
            [ 'return typeof new WeakMap().get;', 'function' ],
            [ 'return typeof new Set().hasOwnProperty;', 'function' ],
            [ 'const set = new Set(); return Set.prototype.add.call(set, "a") === set && set.has("a");', true ],
            [
                'const set = new Set(); Object.defineProperty(set, "probe", { get: Set.prototype.add }); set.probe; ' +
                'return set.has(undefined);',
                true
            ]
        ] as const
    ) {
        test(`evaluates ${body}`, function () {
            assert.deepStrictEqual(runValue(body), evaluated(expected));
        });
    }

    for (
        const body of [
            'const set = new Set(); set.add(compute()); return 1;',
            'new WeakSet().add(1); return 1;',
            'return new WeakMap().has("a");',
            'return new Set([ 1 ]).has(1);',
            'return new Set(compute()).has(1);',
            'return Set.prototype.has.call(new Map(), 1);',
            'return Set.prototype.has.call({}, 1);',
            'const has = new Set().has; return has(1);',
            'return new Set().size;',
            'return typeof new Set()[Symbol.iterator];',
            'return typeof new Map()[Symbol.iterator];',
            'return new Set().has(Math);',
            'shared.add(1); return 1;',
            'return Set.prototype.has.call(shared, 1);',
            'return shared.has(1);'
        ]
    ) {
        test(`leaves ${body} unknown`, function () {
            assert.strictEqual(runValue(body), undefined);
        });
    }

    suite('package-owned collections', function () {
        for (
            const [ name, content, expected ] of [
                [
                    'reads entries added during module initialization',
                    'const seen = new Set(); seen.add("a"); export const has = (key) => seen.has(key);',
                    evaluated(true)
                ],
                [
                    'accepts restored entries',
                    'const seen = new Set(); export function has(key) { seen.add(key); seen.delete(key); return 1; }',
                    evaluated(1)
                ],
                [
                    'accepts an added set entry behind a membership test',
                    'const seen = new Set(); export function has(key) { const target = key; ' +
                    'if (!seen.has(target)) { seen.add(target); } return 1; }',
                    evaluated(1)
                ],
                [
                    'rejects an added set entry',
                    'const seen = new Set(); export function has(key) { seen.add(key); return 1; }',
                    undefined
                ],
                [
                    'rejects an added map entry',
                    'const cache = new Map(); export function has(key) { cache.set(key, 1); return 1; }',
                    undefined
                ]
            ] as const
        ) {
            test(`${name} at load time`, function () {
                assert.deepStrictEqual(
                    valueWithPackage('all', 'import { has } from "color-lib";\nconst value = has("a");', {
                        'index.js': content
                    }),
                    expected
                );
            });
        }
    });

    suite('collections behind a read-only journal', function () {
        for (
            const [ method, key ] of [
                [ 'Set.prototype.add', 'added' ],
                [ 'Set.prototype.delete', 'present' ]
            ] as const
        ) {
            test(`refuses ${method}`, function () {
                const collection = createCollectionRecord(persistent, 'Set');
                collection.defineEntry('present', evaluated('present'));
                const site = createProject().createSourceFile('input.js', 'export {};');
                const functions = new Map(collectionFunctions());
                const bounded = createBoundedEvaluationContext(0, 100);
                const context = {
                    ...bounded,
                    journal: createReadOnlyJournal(bounded.journal),
                    trustsPackageState(allocation: unknown) {
                        return allocation === persistent;
                    }
                };
                const invocation = {
                    callee: evaluated(undefined),
                    thisValue: { value: collection },
                    values: [ evaluated(key) ],
                    site
                };
                assert.strictEqual(functions.get(method)?.(invocation, context), undefined);
                assert.deepStrictEqual(collection.entry('present'), evaluated('present'));
            });
        }
    });
});
