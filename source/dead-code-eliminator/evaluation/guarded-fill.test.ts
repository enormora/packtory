import assert from 'node:assert';
import { suite, test } from 'mocha';
import {
    Node as TypeScriptMorphNode,
    SyntaxKind,
    type CallExpression,
    type Node as TypeScriptMorphNodeType
} from 'ts-morph';
import { assertDefined } from '../../test-libraries/deep-subset-assertion.ts';
import { createProject } from '../../test-libraries/typescript-project.ts';
import type { AbstractValue, AllocatedRecord } from './abstract-value.ts';
import { createLocalScope, writableBinding } from './evaluation-context.ts';
import { changesAreUnobservable, fillGuardAt } from './guarded-fill.ts';
import { createCollectionRecord, createOrdinaryRecord, dataSlot } from './object-model.ts';
import { createStateJournal, type StateJournal } from './state-journal.ts';

const guardedAddition = 'if (!initialized.has(target)) { initialized.add(target); }';

function moduleWith(body: string, extra: string): string {
    return `const initialized = new WeakSet();\nfunction init(target0) { const target = target0;\n${body} }\n${extra}`;
}

function additionIn(content: string): CallExpression {
    const source = createProject().createSourceFile('index.js', content);
    const addition = source.getDescendantsOfKind(SyntaxKind.CallExpression).find(function (call) {
        return call.getText().endsWith('.add(target)');
    });
    assertDefined(addition);
    return addition;
}

function guardScopeIn(content: string): TypeScriptMorphNodeType | undefined {
    return fillGuardAt(additionIn(content))?.scope;
}

const persistent = {};
const temporary = {};

function installedPrototype(): AllocatedRecord {
    const prototype = createOrdinaryRecord(persistent, 'object');
    createOrdinaryRecord(persistent, 'function').defineSlot('prototype', dataSlot({ value: prototype }));
    return prototype;
}

function fillingScope(extra: string): TypeScriptMorphNodeType {
    return createProject()
        .createSourceFile('/project/node_modules/color-lib/index.js', `function init() {}\n${extra}`)
        .getFunctionOrThrow('init');
}

function addGuardedEntry(journal: StateJournal, extra: string): void {
    const collection = createCollectionRecord(persistent, 'WeakSet');
    const key = createOrdinaryRecord(persistent, null);
    journal.defineEntry(collection, key, { value: true });
    journal.noteFillGuard(collection, key, { scope: fillingScope(extra) });
}

function addUnguardedEntry(journal: StateJournal): void {
    journal.defineEntry(createCollectionRecord(persistent, 'Set'), 'key', { value: true });
}

function changeTrackingBinding(journal: StateJournal, value: AbstractValue): void {
    const source = createProject().createSourceFile('index.js', 'let tracked;');
    const cell = writableBinding({ value: undefined }, persistent);
    createLocalScope(new Map()).set(source.getVariableDeclarationOrThrow('tracked'), cell);
    const reference = journal.cell(cell);
    reference.assign?.(value);
}

suite('guarded fills', function () {
    suite('fill guards', function () {
        for (
            const [ name, content ] of [
                [ 'a function declaration', moduleWith(guardedAddition, '') ],
                [
                    'a function expression',
                    `const initialized = new WeakSet();\n(function () { const target = {}; ${guardedAddition} });`
                ],
                [
                    'an arrow function',
                    `const initialized = new WeakSet();\n(() => { const target = {}; ${guardedAddition} });`
                ],
                [
                    'a method',
                    `const initialized = new WeakSet();\n({ fill() { const target = {}; ${guardedAddition} } });`
                ]
            ] as const
        ) {
            test(`finds the scope of a guarded addition in ${name}`, function () {
                const addition = additionIn(content);
                const scope = addition.getFirstAncestor(function (ancestor) {
                    return TypeScriptMorphNode.isFunctionLikeDeclaration(ancestor) ||
                        TypeScriptMorphNode.isFunctionExpression(ancestor);
                });
                assertDefined(scope);
                assert.strictEqual(fillGuardAt(addition)?.scope, scope);
            });
        }

        for (
            const [ name, body, extra ] of [
                [ 'a truthiness test of the collection', `if (initialized) {}\n${guardedAddition}`, '' ],
                [
                    'a parenthesized condition',
                    guardedAddition.replace('(!initialized.has(target))', '((!(initialized.has(target))))'),
                    ''
                ],
                [ 'another membership test', guardedAddition, 'initialized.has({});' ],
                [ 'an unrelated export', guardedAddition, 'export const other = 1;' ]
            ] as const
        ) {
            test(`accepts ${name}`, function () {
                assert.strictEqual(guardScopeIn(moduleWith(body, extra))?.getKind(), SyntaxKind.FunctionDeclaration);
            });
        }

        for (
            const [ name, body, extra ] of [
                [ 'an unguarded addition', 'initialized.add(target);', '' ],
                [ 'an exported collection', guardedAddition, 'export { initialized };' ],
                [ 'an escaping collection', guardedAddition, 'use(initialized);' ],
                [ 'a collection whose size is read', guardedAddition, 'initialized.size;' ],
                [ 'a membership test that is not called', guardedAddition, 'use(initialized.has);' ],
                [ 'a collection called directly', guardedAddition, '(initialized)(1);' ],
                [ 'a collection whose entries are deleted', guardedAddition, 'initialized.delete({});' ],
                [
                    'a membership test of another key',
                    'const other = {}; if (!initialized.has(other)) { initialized.add(target); }',
                    ''
                ],
                [
                    'a membership test of another collection',
                    'if (!others.has(target)) { initialized.add(target); }',
                    'const others = new WeakSet();'
                ],
                [
                    'an addition in the else branch',
                    'if (!initialized.has(target)) {} else { initialized.add(target); }',
                    ''
                ],
                [ 'a condition that is not negated', 'if (initialized.has(target)) { initialized.add(target); }', '' ],
                [ 'another unary operator', 'if (~initialized.has(target)) { initialized.add(target); }', '' ],
                [
                    'a call of a plain function',
                    'if (!isDone(target)) { initialized.add(target); }',
                    'function isDone() {}'
                ],
                [ 'a condition without a call', 'if (!target) { initialized.add(target); }', '' ]
            ] as const
        ) {
            test(`rejects ${name}`, function () {
                assert.strictEqual(guardScopeIn(moduleWith(body, extra)), undefined);
            });
        }

        test('rejects a key that is not constant', function () {
            const content = moduleWith(guardedAddition, '').replace('const target', 'let target');
            assert.strictEqual(guardScopeIn(content), undefined);
        });

        test('rejects a guard at module level', function () {
            const content = `const initialized = new WeakSet();\nconst target = {};\n${guardedAddition}`;
            assert.strictEqual(guardScopeIn(content), undefined);
        });

        test('rejects a site that is not a call', function () {
            const addition = additionIn(moduleWith(guardedAddition, ''));
            assert.strictEqual(fillGuardAt(addition.getExpression()), undefined);
        });

        test('finds the guard of an addition once', function () {
            const addition = additionIn(moduleWith(guardedAddition, ''));
            assert.strictEqual(fillGuardAt(addition), fillGuardAt(addition));
        });
    });

    suite('journal changes', function () {
        for (
            const [ name, change ] of [
                [ 'no change', function () {
                    return undefined;
                } ],
                [ 'a guarded entry', function (journal: StateJournal) {
                    addGuardedEntry(journal, '');
                } ],
                [ 'a guarded fill of an installed prototype', function (journal: StateJournal) {
                    addGuardedEntry(journal, '');
                    journal.defineSlot(installedPrototype(), 'read', dataSlot({ value: 1 }));
                } ],
                [ 'a fresh object in a tracking binding', function (journal: StateJournal) {
                    changeTrackingBinding(journal, { value: createOrdinaryRecord(temporary, null) });
                } ]
            ] as const
        ) {
            test(`hides ${name}`, function () {
                const journal = createStateJournal();
                change(journal);
                assert.strictEqual(changesAreUnobservable(journal, temporary), true);
            });
        }

        for (
            const [ name, change ] of [
                [ 'a changed slot', function (journal: StateJournal) {
                    const record = createOrdinaryRecord(persistent, null);
                    record.defineSlot('read', dataSlot({ value: 1 }));
                    journal.defineSlot(record, 'read', dataSlot({ value: 2 }));
                } ],
                [ 'an unguarded entry', addUnguardedEntry ],
                [ 'an unguarded entry next to a guarded one', function (journal: StateJournal) {
                    addGuardedEntry(journal, '');
                    addUnguardedEntry(journal);
                } ],
                [ 'a guarded entry while a prototype is exposed', function (journal: StateJournal) {
                    addGuardedEntry(journal, 'export const proto = init.prototype;');
                } ],
                [ 'a fill without any guard', function (journal: StateJournal) {
                    journal.defineSlot(installedPrototype(), 'read', dataSlot({ value: 1 }));
                } ],
                [ 'a fill of an object that is not a prototype', function (journal: StateJournal) {
                    addGuardedEntry(journal, '');
                    journal.defineSlot(createOrdinaryRecord(persistent, null), 'read', dataSlot({ value: 1 }));
                } ],
                [ 'a fill of a slot that was read before', function (journal: StateJournal) {
                    const prototype = installedPrototype();
                    addGuardedEntry(journal, '');
                    journal.ownSlot(prototype, 'read');
                    journal.ownSlot(prototype, 'other');
                    journal.defineSlot(prototype, 'read', dataSlot({ value: 1 }));
                } ],
                [ 'a primitive in a tracking binding', function (journal: StateJournal) {
                    changeTrackingBinding(journal, { value: 1 });
                } ]
            ] as const
        ) {
            test(`observes ${name}`, function () {
                const journal = createStateJournal();
                change(journal);
                assert.strictEqual(changesAreUnobservable(journal, temporary), false);
            });
        }
    });
});
