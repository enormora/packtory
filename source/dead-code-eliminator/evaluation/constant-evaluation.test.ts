import assert from 'node:assert';
import { suite, test } from 'mocha';
import { createProject } from '../../test-libraries/typescript-project.ts';
import { isClosureResult } from './abstract-value.ts';
import { createSourceEvaluation, createSourceEvaluations } from './constant-evaluation.ts';

suite('shared source evaluations', function () {
    for (const names of [ [ 'early', 'later', 'after' ], [ 'after', 'later', 'early' ] ]) {
        test(`preserves initialization order when querying ${names.join(', ')}`, function () {
            const source = createProject().createSourceFile(
                'input.ts',
                'const early=read();const later=42;function read(){return later;}const after=read();export{};'
            );
            const evaluation = createSourceEvaluation(source);
            for (const name of names) {
                const expression = source.getVariableDeclarationOrThrow(name).getInitializerOrThrow();
                assert.deepStrictEqual(
                    evaluation.primitiveValue(expression),
                    name === 'early' ? undefined : { value: 42 }
                );
            }
        });
    }

    test('leaves mutually unavailable constants unknown', function () {
        const source = createProject().createSourceFile('input.ts', 'const first=second;const second=first;');
        const evaluation = createSourceEvaluation(source);
        for (const declaration of source.getVariableDeclarations()) {
            assert.strictEqual(evaluation.primitiveValue(declaration.getInitializerOrThrow()), undefined);
        }
    });

    test('preserves the identity of a function read by multiple expressions', function () {
        const source = createProject().createSourceFile(
            'input.ts',
            'const callback=()=>1;const first=callback;const second=callback;'
        );
        const evaluation = createSourceEvaluation(source);
        const first = evaluation.knownValue(source.getVariableDeclarationOrThrow('first').getInitializerOrThrow());
        const second = evaluation.knownValue(source.getVariableDeclarationOrThrow('second').getInitializerOrThrow());
        assert.ok(first !== undefined && isClosureResult(first));
        assert.strictEqual(first.value, second?.value);
    });

    test('rejects syntax nodes that do not produce expression values', function () {
        const source = createProject().createSourceFile('/index.js', 'const value=42;');
        assert.strictEqual(
            createSourceEvaluation(source).primitiveValue(source.getVariableDeclarationOrThrow('value')),
            undefined
        );
    });
    for (
        const [ content, expected ] of [
            [ '{}', true ],
            [ '({value:1})', true ],
            [ 'effect()', false ],
            [ '({value:effect()})', false ]
        ] as const
    ) {
        test(`separates discarded effects from a public primitive result in ${content}`, function () {
            const source = createProject().createSourceFile('input.ts', `const observed=${content};`);
            const expression = source.getVariableDeclarationOrThrow('observed').getInitializerOrThrow();
            const evaluation = createSourceEvaluation(source);
            assert.strictEqual(evaluation.primitiveValue(expression), undefined);
            assert.strictEqual(evaluation.canDiscard(expression), expected);
        });
    }

    test('evaluates each source once and keeps separate modules distinct', function () {
        const project = createProject();
        const sources = [
            { source: project.createSourceFile('first.ts', 'export{};const base=1;const value=base;'), value: 1 },
            { source: project.createSourceFile('second.ts', 'export{};const base=2;const value=base;'), value: 2 }
        ];
        const initialized = new Set();
        const evaluations = createSourceEvaluations(function (source) {
            assert.strictEqual(initialized.has(source), false);
            initialized.add(source);
            return createSourceEvaluation(source);
        });
        for (const { source, value } of sources) {
            const evaluation = evaluations(source);
            assert.strictEqual(evaluations(source), evaluation);
            assert.deepStrictEqual(
                evaluation.knownValue(source.getVariableDeclarationOrThrow('value').getInitializerOrThrow()),
                { value }
            );
            assert.deepStrictEqual(
                evaluation.primitiveValue(source.getVariableDeclarationOrThrow('value').getInitializerOrThrow()),
                { value }
            );
        }
        assert.strictEqual(initialized.size, 2);
    });
});
