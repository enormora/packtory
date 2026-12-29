import assert from 'node:assert';
import { suite, test } from 'mocha';
import { createProject } from '../../test-libraries/typescript-project.ts';
import { bindingReceiverProperties } from './namespace-function-properties.ts';
import type { BindingStability } from './namespace-receiver-analysis.ts';

function receiverProperties(content: string, bindingIsStable: BindingStability): ReadonlySet<string> | undefined {
    const source = createProject().createSourceFile('input.js', content);
    return bindingReceiverProperties(source.getFunction('read'), bindingIsStable, function (name) {
        return new Set([ name ]);
    });
}

function trustsEveryBinding(): boolean {
    return true;
}

function trustsNoBinding(): boolean {
    return false;
}

suite('namespace function properties', function () {
    for (
        const [ content, expected ] of [
            [ 'export function read(){return this.first+this.second;}', new Set([ 'first', 'second' ]) ],
            [ 'export function read(){return 42;}', new Set() ],
            [ 'export function read(key){return this[key];}', undefined ],
            [ 'export function read(){return eval("this.hidden");}', undefined ],
            [ 'export const other=42;', undefined ]
        ] as const
    ) {
        test(`collects receiver reads in ${content}`, function () {
            assert.deepStrictEqual(receiverProperties(content, trustsEveryBinding), expected);
        });
    }

    test('rejects a function whose binding may change', function () {
        assert.strictEqual(
            receiverProperties('export function read(){return this.first;}', trustsNoBinding),
            undefined
        );
    });
});
