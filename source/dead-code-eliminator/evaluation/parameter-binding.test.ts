import assert from 'node:assert';
import { suite, test } from 'mocha';
import { functionBodyValue } from '../../test-libraries/function-body-evaluation.ts';
import { evaluated } from './primitive-value.ts';

suite('parameter binding', function () {
    for (
        const [ body, expected ] of [
            [ 'function read(value = 1) { return value; } return read();', 1 ],
            [ 'function read(value = 1) { return value; } return read(undefined);', 1 ],
            [ 'function read(value = 1) { return value; } return read(2);', 2 ],
            [ 'function read(value = 1) { return value; } return read(null);', null ],
            [ 'function read(first, second = first + 1) { return second; } return read(1);', 2 ],
            [ 'let count = 0; function read(value = count++) { return value; } read(); read(5); return count;', 1 ],
            [ 'const read = (value = 3) => value; return read();', 3 ],
            [ 'const base = 4; function read(value = base) { return value; } return read();', 4 ],
            [ 'function read(value = () => 5) { return value(); } return read();', 5 ],
            [ 'function read(value = typeof Math) { return value; } return read();', 'object' ],
            [ 'function read(...values) { return values.length; } return read();', 0 ],
            [ 'function read(first, ...rest) { return rest[0] * 10 + rest.length; } return read(1, 2, 3);', 22 ],
            [ 'const read = (...values) => values[0]; return read(4);', 4 ],
            [ 'function read(...values) { values.push(5); return values[0]; } return read();', 5 ]
        ] as const
    ) {
        test(`evaluates ${body}`, function () {
            assert.deepStrictEqual(functionBodyValue('', body), evaluated(expected));
        });
    }

    for (
        const body of [
            'function read(value = compute()) { return 1; } return read();',
            'function read(value = value) { return 1; } return read();',
            'const second = 1; function read(first = second, second) { return first; } return read();',
            'function read(first = (() => second)(), second) { return 1; } return read();',
            'function read(value = 1) { return 1; } return read((function () {}).name);',
            'function read(...[ value ]) { return 1; } return read(1);',
            'function read({ value }) { return 1; } return read({});'
        ]
    ) {
        test(`leaves ${body} unknown`, function () {
            assert.strictEqual(functionBodyValue('', body), undefined);
        });
    }
});
