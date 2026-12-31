import assert from 'node:assert';
import { suite, test } from 'mocha';
import { SyntaxKind } from 'ts-morph';
import { createProject } from '../../test-libraries/typescript-project.ts';
import { createBoundedEvaluationContext } from '../../test-libraries/bounded-evaluation-context.ts';
import type { Allocation } from './abstract-value.ts';
import { bindingReference } from './binding-reference.ts';
import { writableBinding } from './local-scope.ts';

suite('binding references of an evaluation', function () {
    test('reads and journals a persistent cell', function () {
        const source = createProject().createSourceFile('input.js', 'undeclared;');
        const identifier = source.getFirstDescendantByKindOrThrow(SyntaxKind.Identifier);
        const persistent = {};
        const context = {
            ...createBoundedEvaluationContext(0, 100),
            trustsPackageState(allocation: Allocation) {
                return allocation === persistent;
            }
        };
        const cell = writableBinding({ value: 1 }, persistent);
        context.locals.set(identifier, cell);
        const reference = bindingReference(identifier, context);
        assert.deepStrictEqual(reference?.assign?.({ value: 2 }), { value: 2 });
        assert.deepStrictEqual(bindingReference(identifier, context)?.value, { value: 2 });
        assert.deepStrictEqual(cell.value, { value: 1 });
    });

    test('hides a writable cell from an earlier evaluation that has no declared name', function () {
        const source = createProject().createSourceFile('input.js', 'undeclared;');
        const identifier = source.getFirstDescendantByKindOrThrow(SyntaxKind.Identifier);
        const context = createBoundedEvaluationContext(0, 100);
        context.locals.set(identifier, writableBinding({ value: 1 }, {}));
        const reference = bindingReference(identifier, context);
        assert.deepStrictEqual(reference, { value: { value: { opaque: 'value', origin: undefined } } });
    });
});
