import assert from 'node:assert';
import { suite, test } from 'mocha';
import { SyntaxKind } from 'ts-morph';
import { describeControlFlowStatementKind } from './control-flow-statement-description.ts';

suite('control flow statement description', function () {
    test('describeControlFlowStatementKind maps control-flow statements to labels', function () {
        const expectedLabels = new Map([
            [ SyntaxKind.IfStatement, 'if statement' ],
            [ SyntaxKind.ForStatement, 'for statement' ],
            [ SyntaxKind.ForInStatement, 'for-in statement' ],
            [ SyntaxKind.ForOfStatement, 'for-of statement' ],
            [ SyntaxKind.WhileStatement, 'while statement' ],
            [ SyntaxKind.DoStatement, 'do-while statement' ],
            [ SyntaxKind.SwitchStatement, 'switch statement' ],
            [ SyntaxKind.TryStatement, 'try statement' ],
            [ SyntaxKind.ThrowStatement, 'throw statement' ],
            [ SyntaxKind.LabeledStatement, 'labeled statement' ],
            [ SyntaxKind.Block, 'block statement' ]
        ]);

        for (const [ kind, label ] of expectedLabels) {
            assert.strictEqual(describeControlFlowStatementKind(kind), label);
        }
        assert.strictEqual(describeControlFlowStatementKind(SyntaxKind.ExpressionStatement), undefined);
    });
});
