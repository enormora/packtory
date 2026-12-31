import assert from 'node:assert';
import { suite, test } from 'mocha';
import { createBoundedEvaluationContext } from '../../test-libraries/bounded-evaluation-context.ts';
import { assertPresent } from '../../test-libraries/deep-subset-assertion.ts';
import {
    capturingClosure,
    closureIn,
    constantName,
    counted,
    createPackageCallSources,
    freshRecord,
    packageClosure,
    root,
    symbolCreation,
    type Invoke
} from '../../test-libraries/package-call-summary-fixtures.ts';
import { objectOfResult, dataSlot, type AbstractValue, type AllocatedRecord, type Closure } from './abstract-value.ts';
import type { EvaluationContext } from './evaluation-context.ts';
import { createArrayRecord, createOrdinaryRecord } from './allocated-record.ts';
import { summarizedPackageCall, type PackageCall } from './package-call-summary.ts';
import { createReadOnlyJournal } from './state-journal.ts';

type ContextChange = (context: EvaluationContext) => EvaluationContext;

function callWith(closure: Closure, values: readonly AbstractValue[] = []): PackageCall {
    return { closure, thisValue: undefined, values };
}

function recordOf(value: AbstractValue | undefined): AllocatedRecord {
    return assertPresent(value === undefined ? undefined : objectOfResult(value));
}

function slotKeys(count: number): readonly string[] {
    return Array.from({ length: count }, function (_unused, index) {
        return String(index);
    });
}

function returnsOne(): AbstractValue {
    return { value: 1 };
}

function packageCall(): PackageCall {
    return callWith(packageClosure());
}

function readOnly(context: EvaluationContext): EvaluationContext {
    return { ...context, journal: createReadOnlyJournal(context.journal) };
}

function readOnlyAround(context: EvaluationContext): readonly EvaluationContext[] {
    return [ readOnly(root()), context, readOnly(root()) ];
}

function tightBudget(): EvaluationContext {
    return createBoundedEvaluationContext(0, 1);
}

function withConstant(value: number): EvaluationContext {
    return root({
        readConstant() {
            return { value };
        }
    });
}

function readsTwoSteps(context: EvaluationContext): AbstractValue | undefined {
    const first = context.consume();
    const second = context.consume();
    return first && second ? { value: 1 } : undefined;
}

function exhaustsAndKnows(context: EvaluationContext): AbstractValue {
    context.consume();
    context.consume();
    return { value: 1 };
}

function consumesOneStep(context: EvaluationContext): undefined {
    context.consume();
    return undefined;
}

function callsAfter(invoke: Invoke, contexts: readonly EvaluationContext[], call: PackageCall): number {
    const counter = counted(invoke);
    for (const context of contexts) {
        summarizedPackageCall(call, context, counter.invoke);
    }
    return counter.calls();
}

function withFreshReceiver(
    closure: Closure,
    context: EvaluationContext,
    invoke: Invoke
): readonly [AbstractValue, AbstractValue | undefined] {
    const input = freshRecord(context);
    return [
        input,
        summarizedPackageCall({ closure, thisValue: input, values: [] }, { ...context, thisValue: input }, invoke)
    ];
}

suite('package call summaries', function () {
    suite('reuse', function () {
        test('reuses a summary for a repeated package call with the same inputs', function () {
            const call = callWith(packageClosure(), [ { value: 1 } ]);
            const counter = counted(freshRecord);
            const contexts = [ root(), root() ];
            const results = contexts.map(function (context) {
                return recordOf(summarizedPackageCall(call, context, counter.invoke));
            });

            assert.strictEqual(counter.calls(), 1);
            assert.deepStrictEqual(
                results.map(function ({ allocation }) {
                    return allocation;
                }),
                contexts.map(function ({ allocation }) {
                    return allocation;
                })
            );
        });

        test('hands out independent results for every reuse', function () {
            const call = packageCall();
            const context = root();
            const counter = counted(freshRecord);
            const results = new Set(
                [ 0, 1, 2 ].map(function () {
                    return recordOf(summarizedPackageCall(call, context, counter.invoke));
                })
            );

            assert.strictEqual(counter.calls(), 1);
            assert.strictEqual(results.size, 3);
        });

        test('replays the writes a reused call made to existing state', function () {
            const target = createOrdinaryRecord({}, null);
            const second = root();
            const calls = callsAfter(
                function (context) {
                    context.journal.defineSlot(target, 'filled', dataSlot({ value: 1 }));
                    return { value: 1 };
                },
                [ root(), second ],
                packageCall()
            );

            assert.strictEqual(calls, 1);
            assert.deepStrictEqual(second.journal.ownSlot(target, 'filled'), dataSlot({ value: 1 }));
        });

        test('maps fresh inputs of a reused call to the inputs of the current call', function () {
            const closure = packageClosure();
            const counter = counted(function (context) {
                const result = createOrdinaryRecord(context.allocation, null);
                result.defineSlot('input', dataSlot(context.thisValue ?? { value: undefined }));
                return { value: result };
            });
            const pairs = [ root(), root() ].map(function (context) {
                return withFreshReceiver(closure, context, counter.invoke);
            });

            assert.strictEqual(counter.calls(), 1);
            assert.ok(
                pairs.every(function ([ input, result ]) {
                    return recordOf(input) === recordOf(recordOf(result).ownSlot('input')?.value);
                })
            );
        });

        test('reuses a known result at any call depth', function () {
            assert.strictEqual(
                callsAfter(
                    returnsOne,
                    [ root({ depth: 3 }), root({ depth: 0 }) ],
                    packageCall()
                ),
                1
            );
        });

        test('reuses an unknown result only at the same or a deeper call depth', function () {
            const depths = [ 3, 3, 4, 2 ].map(function (depth) {
                return root({ depth });
            });

            assert.strictEqual(
                callsAfter(
                    function () {
                        return undefined;
                    },
                    depths,
                    packageCall()
                ),
                2
            );
        });

        test('keeps a known result although the budget ran out', function () {
            assert.strictEqual(callsAfter(exhaustsAndKnows, [ tightBudget(), tightBudget() ], packageCall()), 1);
        });

        test('keeps an unknown result that stayed within the budget', function () {
            assert.strictEqual(callsAfter(consumesOneStep, [ root(), root() ], packageCall()), 1);
        });

        test('keeps the summary of the outer call when the same call nests while recording', function () {
            const call = packageCall();
            const counter = counted(function (context): AbstractValue | undefined {
                if (counter.calls() > 1) {
                    return { value: 2 };
                }
                const nested = summarizedPackageCall(call, context, counter.invoke);
                return { value: nested === undefined ? 0 : 1 };
            });
            const outer = summarizedPackageCall(call, root(), counter.invoke);
            const reused = summarizedPackageCall(call, root(), counter.invoke);

            assert.deepStrictEqual([ outer, reused, counter.calls() ], [ { value: 1 }, { value: 1 }, 2 ]);
        });
    });

    suite('dependencies', function () {
        type InvokeWithChangedDependency = { readonly run: Invoke; readonly change: ContextChange; };
        const changes: readonly (readonly [string, () => InvokeWithChangedDependency])[] = [
            [
                'a slot it read changed',
                function () {
                    const shared = createOrdinaryRecord({}, null);
                    return {
                        run(context) {
                            return context.journal.ownSlot(shared, 'value')?.value ?? { value: 0 };
                        },
                        change(context) {
                            context.journal.defineSlot(shared, 'value', dataSlot({ value: 2 }));
                            return context;
                        }
                    };
                }
            ],
            [
                'a trust decision differs',
                function () {
                    return {
                        run(context) {
                            return { value: context.trustsPackageState({}) };
                        },
                        change(context) {
                            return {
                                ...context,
                                trustsPackageState() {
                                    return true;
                                }
                            };
                        }
                    };
                }
            ],
            [
                'a constant it read differs',
                function () {
                    const name = constantName(createPackageCallSources().dependency);
                    return {
                        run(context) {
                            return context.readConstant(name) ?? { value: 0 };
                        },
                        change(context) {
                            return {
                                ...context,
                                readConstant() {
                                    return { value: 3 };
                                }
                            };
                        }
                    };
                }
            ]
        ];
        for (const [ name, create ] of changes) {
            test(`interprets the call again when ${name}`, function () {
                const { run, change } = create();
                const contexts = [ root(), root(), change(root()) ];

                assert.strictEqual(callsAfter(run, contexts, packageCall()), 2);
            });
        }
    });

    suite('eligibility', function () {
        test('does not summarize calls of functions outside packages', function () {
            const call = callWith(closureIn(createPackageCallSources().bundle));

            assert.strictEqual(callsAfter(returnsOne, [ root(), root() ], call), 2);
        });

        test('neither records nor reuses summaries in a journal that refuses writes', function () {
            const contexts = readOnlyAround(root());

            assert.strictEqual(callsAfter(returnsOne, contexts, packageCall()), 3);
        });

        test('keeps separate summaries for different interpretation modes', function () {
            const call = packageCall();
            const contexts = [
                root(),
                root({ interpretPackages: true }),
                root({ mayInterpretPackages: false }),
                root()
            ];

            assert.deepStrictEqual(
                contexts.map(function (context) {
                    return callsAfter(returnsOne, [ context ], call);
                }),
                [
                    1,
                    1,
                    1,
                    0
                ]
            );
        });

        test('keeps separate summaries for different arguments', function () {
            const closure = packageClosure();
            const calls = [ 1, 2, 1 ].map(function (value) {
                return callWith(closure, [ { value } ]);
            });

            assert.deepStrictEqual(
                calls.map(function (call) {
                    return callsAfter(returnsOne, [ root() ], call);
                }),
                [ 1, 1, 0 ]
            );
        });

        test('does not keep an unknown result that ran out of evaluation budget', function () {
            assert.strictEqual(
                callsAfter(readsTwoSteps, [ tightBudget(), tightBudget() ], packageCall()),
                2
            );
        });

        test('does not summarize calls that create symbols', function () {
            const contexts = [ root(), root() ];
            const { dependency } = createPackageCallSources();
            const call = callWith(closureIn(dependency));
            assert.strictEqual(callsAfter(symbolCreation(dependency), contexts, call), 2);
        });

        test('does not summarize calls that change their fresh inputs', function () {
            const closure = packageClosure();
            const counter = counted(function (context) {
                recordOf(context.thisValue).defineSlot('changed', dataSlot({ value: 1 }));
                return { value: 1 };
            });
            const contexts = [ root(), root() ];
            for (const context of contexts) {
                withFreshReceiver(closure, context, counter.invoke);
            }

            assert.strictEqual(counter.calls(), 2);
        });

        test('interprets a call again while the same call is still being recorded', function () {
            const call = packageCall();
            const counter = counted(function (context): AbstractValue | undefined {
                return counter.calls() === 1 ? summarizedPackageCall(call, context, counter.invoke) : { value: 1 };
            });
            summarizedPackageCall(call, root(), counter.invoke);

            assert.strictEqual(counter.calls(), 2);
        });
    });

    suite('limits', function () {
        test('keeps at most four summaries for the same inputs', function () {
            const contexts = [ 1, 2, 3, 4, 4, 5, 5 ].map(withConstant);
            const name = constantName(createPackageCallSources().dependency);

            assert.strictEqual(
                callsAfter(
                    function (context) {
                        return context.readConstant(name) ?? { value: 0 };
                    },
                    contexts,
                    packageCall()
                ),
                6
            );
        });

        test('keeps summaries for at most 32 input shapes of a function', function () {
            const closure = packageClosure();
            const counter = counted(function () {
                return { value: 1 };
            });
            for (const value of [
                ...Array.from({ length: 33 }, function (_unused, index) {
                    return index;
                }),
                32,
                31,
                0
            ]) {
                summarizedPackageCall(callWith(closure, [ { value } ]), root(), counter.invoke);
            }

            assert.strictEqual(counter.calls(), 34);
        });

        test('does not summarize calls with inputs too large to fingerprint', function () {
            const closure = packageClosure();
            const counter = counted(function () {
                return { value: 1 };
            });
            const contexts = [ root(), root() ];
            for (const context of contexts) {
                const elements = Array.from({ length: 300 }, function () {
                    return freshRecord(context);
                });
                const values = [ { value: createArrayRecord(context.allocation, elements) } ];
                summarizedPackageCall(callWith(closure, values), context, counter.invoke);
            }

            assert.strictEqual(counter.calls(), 2);
        });

        test('does not summarize calls whose inputs grow too large to fingerprint', function () {
            const closure = packageClosure();
            const counter = counted(function (context) {
                const receiver = recordOf(context.thisValue);
                const keys = slotKeys(300);
                for (const key of keys) {
                    receiver.defineSlot(key, dataSlot(freshRecord(context)));
                }
                return { value: 1 };
            });
            const contexts = [ root(), root() ];
            for (const context of contexts) {
                withFreshReceiver(closure, context, counter.invoke);
            }

            assert.strictEqual(counter.calls(), 2);
        });

        test('keeps separate summaries for closures of one function that capture different values', function () {
            const declaration = packageClosure().closure;
            const counter = counted(function () {
                return { value: 1 };
            });
            for (const captured of [ 1, 2 ]) {
                const context = root();
                summarizedPackageCall(
                    callWith(capturingClosure(declaration, captured, context)),
                    context,
                    counter.invoke
                );
            }

            assert.strictEqual(counter.calls(), 2);
        });
    });
});
