import assert from 'node:assert';
import { suite, test } from 'mocha';
import { createProject } from '../../test-libraries/typescript-project.ts';
import { objectLiteralIsSpreadSafe } from './object-data-shape.ts';

suite('object literal spread safety', function () {
    for (
        const [ expression, spreadSafe ] of [
            [ '{ value: 1, method() {} }', true ],
            [ '{ get value() { return 1; } }', false ],
            [ '{ set value(input) {} }', false ],
            [ 'createValue()', false ]
        ] as const
    ) {
        test(`checks whether ${expression} is a spread-safe literal`, function () {
            const source = createProject().createSourceFile('input.ts', `const value = ${expression};`);
            const initializer = source.getVariableDeclarationOrThrow('value').getInitializerOrThrow();
            assert.strictEqual(objectLiteralIsSpreadSafe(initializer), spreadSafe);
        });
    }
});
