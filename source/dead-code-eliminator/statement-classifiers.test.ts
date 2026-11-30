import assert from 'node:assert';
import { suite, test } from 'mocha';
import { SyntaxKind, type SourceFile, type Statement, type Expression } from 'ts-morph';
import { createProject } from '../test-libraries/typescript-project.ts';
import { createExpressionPurityChecker } from './expression-purity.ts';
import { classifyStatement } from './statement-classifiers.ts';
import { createRuntimeSourceEvaluation } from './evaluation/constant-evaluation.ts';

function firstStatementOfKind(content: string, kind: SyntaxKind): Statement {
    const project = createProject({ withFiles: [ { filePath: 'index.ts', content } ] });
    const sourceFile: SourceFile = project.getSourceFileOrThrow('index.ts');

    const statement = sourceFile.getStatements().find(function (candidate) {
        return candidate.getKind() === kind;
    });
    return statement ?? assert.fail('Expected a statement of the requested kind');
}

const isPure = createExpressionPurityChecker();
const propertyKeyFor = function (expression: Expression): string | undefined {
    const value = createRuntimeSourceEvaluation(expression.getSourceFile()).primitiveValue(expression);
    return value === undefined ? undefined : String(value.value);
};

suite('statement-classifiers', function () {
    test('classifyStatement handles ImportDeclaration to a classifier that flags .css imports', function () {
        const statement = firstStatementOfKind('import "./style.css";', SyntaxKind.ImportDeclaration);

        assert.strictEqual(classifyStatement(statement, isPure, propertyKeyFor), 'css import');
    });

    test('classifyStatement handles ImportDeclaration to a classifier that returns undefined for non-css imports', function () {
        const statement = firstStatementOfKind('import "./other.js";', SyntaxKind.ImportDeclaration);

        assert.strictEqual(classifyStatement(statement, isPure, propertyKeyFor), undefined);
    });

    test('classifyStatement handles ExpressionStatement to a classifier that always reports it as a side effect', function () {
        const statement = firstStatementOfKind('foo();', SyntaxKind.ExpressionStatement);

        assert.strictEqual(classifyStatement(statement, isPure, propertyKeyFor), 'expression statement');
    });

    suite('variable declarations', function () {
        for (
            const [ content, expected ] of [
                [ 'using resource={};', 'resource declaration' ],
                [ 'using resource=1;', 'resource declaration' ],
                [ 'using resource=null;', undefined ],
                [ 'using resource=undefined;', undefined ],
                [ 'using first=null,second=1;', 'resource declaration' ],
                [ 'await using resource=null;export {};', 'resource declaration' ]
            ] as const
        ) {
            test(`classifies resource effects in ${content}`, function () {
                const statement = firstStatementOfKind(content, SyntaxKind.VariableStatement);
                assert.strictEqual(classifyStatement(statement, isPure, propertyKeyFor), expected);
            });
        }

        test('classifyStatement handles VariableStatement to a classifier that flags impure initializers', function () {
            const statement = firstStatementOfKind('const x = Math.random();', SyntaxKind.VariableStatement);

            assert.strictEqual(classifyStatement(statement, isPure, propertyKeyFor), 'variable initializer');
        });

        test('classifyStatement handles VariableStatement to a classifier that returns undefined for pure initializers', function () {
            const statement = firstStatementOfKind('const x = 1;', SyntaxKind.VariableStatement);

            assert.strictEqual(classifyStatement(statement, isPure, propertyKeyFor), undefined);
        });

        for (
            const content of [
                'const { x } = { get x() { return 1; } };',
                'const [x] = [1];',
                'const {} = null;',
                'const [] = null;'
            ]
        ) {
            test(`statementClassifiers flags binding evaluation in ${content}`, function () {
                const statement = firstStatementOfKind(content, SyntaxKind.VariableStatement);

                assert.strictEqual(classifyStatement(statement, isPure, propertyKeyFor), 'variable binding pattern');
            });
        }
    });

    test('classifyStatement handles ClassDeclaration to a classifier that flags decorated classes', function () {
        const statement = firstStatementOfKind(
            'function dec(_: unknown): void {}\n@dec\nclass Foo { method() { return 1; } }',
            SyntaxKind.ClassDeclaration
        );

        assert.strictEqual(classifyStatement(statement, isPure, propertyKeyFor), 'class declaration');
    });

    test('classifyStatement handles ClassDeclaration to a classifier that returns undefined for plain classes', function () {
        const statement = firstStatementOfKind('class Foo { method() { return 1; } }', SyntaxKind.ClassDeclaration);

        assert.strictEqual(classifyStatement(statement, isPure, propertyKeyFor), undefined);
    });

    test('classifyStatement handles ExportAssignment to a classifier that flags impure default exports', function () {
        const statement = firstStatementOfKind('export default Math.random();', SyntaxKind.ExportAssignment);

        assert.strictEqual(classifyStatement(statement, isPure, propertyKeyFor), 'export assignment');
    });

    test('classifyStatement handles ExportAssignment to a classifier that returns undefined for pure default exports', function () {
        const statement = firstStatementOfKind('export default 1;', SyntaxKind.ExportAssignment);

        assert.strictEqual(classifyStatement(statement, isPure, propertyKeyFor), undefined);
    });
});
