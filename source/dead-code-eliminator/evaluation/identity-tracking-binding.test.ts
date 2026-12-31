import assert from 'node:assert';
import { suite, test } from 'mocha';
import type { Node as TypeScriptMorphNode } from 'ts-morph';
import { createProject } from '../../test-libraries/typescript-project.ts';
import type { AbstractValue, BindingCell } from './abstract-value.ts';
import { createLocalScope, writableBinding } from './evaluation-context.ts';
import { cellChangeIsUnobservable } from './identity-tracking-binding.ts';
import { createOrdinaryRecord } from './allocated-record.ts';

const persistent = {};
const temporary = {};

function cellOf(declaration: TypeScriptMorphNode): BindingCell {
    const cell = writableBinding({ value: undefined }, persistent);
    createLocalScope(new Map()).set(declaration, cell);
    return cell;
}

function trackingCell(uses: string): BindingCell {
    const source = createProject().createSourceFile('index.js', `let tracked;\n${uses}`);
    return cellOf(source.getVariableDeclarationOrThrow('tracked'));
}

function freshObject(): AbstractValue {
    return { value: createOrdinaryRecord(temporary, null) };
}

suite('identity tracking binding', function () {
    for (
        const uses of [
            '',
            'tracked = {};',
            'tracked === other;',
            'other !== tracked;',
            'let unrelated; use(unrelated);'
        ]
    ) {
        test(`hides a fresh object stored in a binding used as "${uses}"`, function () {
            const change = { cell: trackingCell(uses), value: freshObject() };
            assert.strictEqual(cellChangeIsUnobservable(change, temporary), true);
        });
    }

    for (
        const uses of [
            'tracked == other;',
            'let held; held = tracked;',
            'tracked ||= null;',
            'tracked ? 1 : 0;',
            'tracked + 1;',
            'use(tracked);',
            'tracked === other; use(tracked);'
        ]
    ) {
        test(`observes a fresh object stored in a binding used as "${uses}"`, function () {
            const change = { cell: trackingCell(uses), value: freshObject() };
            assert.strictEqual(cellChangeIsUnobservable(change, temporary), false);
        });
    }

    test('observes a primitive', function () {
        const change = { cell: trackingCell(''), value: { value: 1 } };
        assert.strictEqual(cellChangeIsUnobservable(change, temporary), false);
    });

    test('observes an object that existed before', function () {
        const change = { cell: trackingCell(''), value: { value: createOrdinaryRecord(persistent, null) } };
        assert.strictEqual(cellChangeIsUnobservable(change, temporary), false);
    });

    test('observes a change of a binding that is not a variable', function () {
        const source = createProject().createSourceFile('index.js', 'function tracked() {}');
        const change = { cell: cellOf(source.getFunctionOrThrow('tracked')), value: freshObject() };
        assert.strictEqual(cellChangeIsUnobservable(change, temporary), false);
    });
});
