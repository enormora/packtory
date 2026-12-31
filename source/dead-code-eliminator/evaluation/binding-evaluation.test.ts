import assert from 'node:assert';
import { suite, test } from 'mocha';
import { SyntaxKind } from 'ts-morph';
import { createProject } from '../../test-libraries/typescript-project.ts';
import { createBoundedEvaluationContext } from '../../test-libraries/bounded-evaluation-context.ts';
import { assertDefined } from '../../test-libraries/deep-subset-assertion.ts';
import { maximumEvaluationDepth } from './evaluation-context.ts';
import { initializeLocalBinding } from './binding-evaluation.ts';
import { readOnlyBinding, writableBinding } from './local-scope.ts';

suite('local binding evaluation bounds', function () {
    for (
        const [ content, depth, expected ] of [
            [ 'const {value}={value:void 0};', 0, true ],
            [ 'const {value}={};', 0, false ],
            [ 'const {first,second}={first:1};', 0, false ],
            [ 'const {...rest}={rest:42};', 0, false ],
            [ 'const {value}={value:42};', maximumEvaluationDepth - 1, false ]
        ] as const
    ) {
        test(`initializes only selected own properties at depth ${depth} in ${content}`, function () {
            const source = createProject().createSourceFile('input.js', content);
            const declaration = source.getFirstDescendantByKindOrThrow(SyntaxKind.VariableDeclaration);
            const context = createBoundedEvaluationContext(0, 100);
            const value = context.evaluate(declaration.getInitializerOrThrow(), context);
            assertDefined(value);
            assert.strictEqual(
                initializeLocalBinding(declaration, value, readOnlyBinding, { ...context, depth }),
                expected
            );
        });
    }

    test('does not read a property when its computed key is unknown', function () {
        const source = createProject().createSourceFile('input.js', 'const {[missing]:value}=record;');
        const declaration = source.getFirstDescendantByKindOrThrow(SyntaxKind.VariableDeclaration);
        assert.strictEqual(
            initializeLocalBinding(
                declaration,
                {
                    value: {
                        allocation: {},
                        prototype: 'object',
                        mutable: true,
                        ownSlot() {
                            assert.fail('An unknown key cannot select an own property');
                        },
                        ownEntries() {
                            assert.fail('An unknown key cannot list own properties');
                        },
                        defineSlot() {
                            assert.fail('An unknown key cannot define a property');
                        },
                        collection: undefined,
                        entry() {
                            assert.fail('An unknown key cannot read entries');
                        },
                        defineEntry() {
                            assert.fail('An unknown key cannot define entries');
                        },
                        collectionEntries() {
                            assert.fail('An unknown key cannot list entries');
                        },
                        copy() {
                            assert.fail('An unknown key cannot copy a record');
                        }
                    }
                },
                readOnlyBinding,
                createBoundedEvaluationContext(0, 100)
            ),
            false
        );
    });
    for (const [ depth, fuel ] of [ [ maximumEvaluationDepth, 100 ], [ 0, 0 ] ] as const) {
        test(`rejects binding initialization at depth ${depth} with ${fuel} steps`, function () {
            const source = createProject().createSourceFile('index.ts', 'const value=42;');
            const declaration = source.getVariableDeclarationOrThrow('value');
            const context = createBoundedEvaluationContext(depth, fuel);
            assert.strictEqual(initializeLocalBinding(declaration, { value: 42 }, readOnlyBinding, context), false);
            assert.strictEqual(context.locals.get(declaration), undefined);
        });
    }

    for (const writable of [ true, false ]) {
        test(`retains binding mutability ${writable}`, function () {
            const source = createProject().createSourceFile('index.ts', 'let value=21;');
            const declaration = source.getVariableDeclarationOrThrow('value');
            const context = createBoundedEvaluationContext(0, 100);
            const createReference = writable ? writableBinding : readOnlyBinding;
            assert.strictEqual(initializeLocalBinding(declaration, { value: 21 }, createReference, context), true);
            const reference = context.locals.get(declaration);
            assertDefined(reference);
            assert.deepStrictEqual(reference.assign?.({ value: 42 }), writable ? { value: 42 } : undefined);
            assert.deepStrictEqual(reference.value, { value: writable ? 42 : 21 });
        });
    }

    for (const pattern of [ '{value}', '[value]' ]) {
        test(`does not infer primitive destructuring values for ${pattern}`, function () {
            const source = createProject().createSourceFile('index.ts', `const ${pattern}=42;`);
            const declaration = source.getFirstDescendantByKindOrThrow(SyntaxKind.VariableDeclaration);
            assert.strictEqual(
                initializeLocalBinding(
                    declaration,
                    { value: 42 },
                    readOnlyBinding,
                    createBoundedEvaluationContext(0, 100)
                ),
                false
            );
        });
    }
});
