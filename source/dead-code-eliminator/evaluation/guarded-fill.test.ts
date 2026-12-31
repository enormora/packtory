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
import { fillGuardAt } from './guarded-fill.ts';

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

suite('guarded fills', function () {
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
