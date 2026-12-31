import assert from 'node:assert';
import { suite, test } from 'mocha';
import { assertPresent } from '../../test-libraries/deep-subset-assertion.ts';
import { createProject } from '../../test-libraries/typescript-project.ts';
import {
    objectOfResult,
    opaqueResult,
    isRecordKey,
    accessorSlot,
    dataSlot,
    type AbstractValue,
    type AllocatedRecord,
    type Allocation,
    type BindingCell,
    type ClassValue,
    type Closure,
    type LocalScope
} from './abstract-value.ts';
import { readOnlyBinding, writableBinding, createLocalScope } from './evaluation-context.ts';
import { createBoundClosureValue, createClosureValue } from './function-object.ts';
import { createArrayRecord, createCollectionRecord, createOrdinaryRecord } from './allocated-record.ts';
import { createValueCloning } from './value-cloning.ts';
import type { ValueIdentity } from './value-identity.ts';

const from: Allocation = {};
const to: Allocation = {};

type OwnedIdentities = {
    readonly scope: LocalScope;
    readonly closure: Closure;
    readonly classValue: ClassValue;
    readonly identities: readonly ValueIdentity[];
};

function exampleDeclaration(): ReturnType<ReturnType<typeof createProject>['createSourceFile']> {
    return createProject().createSourceFile('input.js', 'function example() {}\nclass Example {}');
}

function recordOf(value: AbstractValue | undefined): AllocatedRecord {
    return assertPresent(value === undefined ? undefined : objectOfResult(value));
}

function slotValue(record: AllocatedRecord, key: string): AbstractValue | undefined {
    return record.ownSlot(key)?.value;
}

function closureOf(value: AbstractValue | undefined): Closure {
    const closure = value?.value;
    assert.ok(typeof closure === 'object' && closure !== null && Object.hasOwn(closure, 'closure'));
    return closure as Closure;
}

function ownedIdentities(): OwnedIdentities {
    const source = exampleDeclaration();
    const declaration = source.getFunctionOrThrow('example');
    const cell = writableBinding({ value: 1 }, from);
    const scope = createLocalScope(new Map());
    scope.set(declaration, cell);
    const closure = createClosureValue(declaration, scope, undefined, from).value;
    const classValue: ClassValue = {
        classNode: source.getClassOrThrow('Example'),
        scope,
        parent: undefined,
        object: createOrdinaryRecord(from, 'function'),
        instanceFields: []
    };
    const identities: readonly ValueIdentity[] = [
        { kind: 'cell', identity: cell },
        { kind: 'class', identity: classValue },
        { kind: 'closure', identity: closure },
        { kind: 'record', identity: createOrdinaryRecord(from, null) },
        { kind: 'scope', identity: scope }
    ];
    return { scope, closure, classValue, identities };
}

function mismatchedPairs(identities: readonly ValueIdentity[]): readonly (readonly [ValueIdentity, ValueIdentity])[] {
    return identities.flatMap(function (original) {
        return identities
            .filter(function (other) {
                return other.kind !== original.kind;
            })
            .map(function (other) {
                return [ original, other ] as const;
            });
    });
}

function scopeWith(declaration: Closure['closure'], cell: BindingCell): LocalScope {
    const scope = createLocalScope(new Map());
    scope.set(declaration, cell);
    return scope;
}

function recordWithSlots(slots: Readonly<Record<string, AbstractValue>>): AllocatedRecord {
    const record = createOrdinaryRecord(from, null);
    for (const [ key, value ] of Object.entries(slots)) {
        record.defineSlot(key, dataSlot(value));
    }
    return record;
}

suite('value cloning', function () {
    suite('records', function () {
        test('shares values that the source allocation does not own', function () {
            const shared = createOrdinaryRecord({}, null);
            const cloning = createValueCloning(from, to, []);
            const opaque = opaqueResult('value');

            assert.strictEqual(cloning.value({ value: shared }).value, shared);
            assert.strictEqual(cloning.value(opaque), opaque);
            assert.deepStrictEqual(cloning.value({ value: 1 }), { value: 1 });
        });

        test('clones an owned record with its slot attributes into the target allocation', function () {
            const record = createOrdinaryRecord(from, 'object');
            const hidden = { ...dataSlot({ value: 1 }), writable: false, enumerable: false };
            record.defineSlot('fixed', hidden);
            const clone = recordOf(createValueCloning(from, to, []).value({ value: record }));

            assert.notStrictEqual(clone, record);
            assert.partialDeepStrictEqual(clone, { allocation: to, prototype: 'object' });
            assert.deepStrictEqual(clone.ownSlot('fixed'), hidden);
        });

        test('clones accessor slots with their getter and setter', function () {
            const getter = createOrdinaryRecord(from, 'function');
            const record = createOrdinaryRecord(from, null);
            record.defineSlot('accessor', accessorSlot({ value: getter }, undefined));
            const slot = recordOf(createValueCloning(from, to, []).value({ value: record })).ownSlot('accessor');

            assert.partialDeepStrictEqual(slot, { kind: 'accessor', setter: undefined });
            assert.strictEqual(recordOf(slot?.getter).allocation, to);
            assert.notStrictEqual(recordOf(slot?.getter), getter);
        });

        test('keeps shared and cyclic references within one cloning', function () {
            const child = createOrdinaryRecord(from, null);
            const record = recordWithSlots({ first: { value: child }, second: { value: child } });
            record.defineSlot('self', dataSlot({ value: record }));
            const clone = recordOf(createValueCloning(from, to, []).value({ value: record }));

            assert.strictEqual(recordOf(slotValue(clone, 'first')), recordOf(slotValue(clone, 'second')));
            assert.notStrictEqual(recordOf(slotValue(clone, 'first')), child);
            assert.strictEqual(recordOf(slotValue(clone, 'self')), clone);
        });

        test('clones an owned prototype and keeps a shared one', function () {
            const ownedPrototype = createOrdinaryRecord(from, null);
            const sharedPrototype = createOrdinaryRecord({}, null);
            const cloning = createValueCloning(from, to, []);
            const owned = recordOf(cloning.value({ value: createOrdinaryRecord(from, ownedPrototype) }));
            const shared = recordOf(cloning.value({ value: createOrdinaryRecord(from, sharedPrototype) }));

            assert.strictEqual(owned.prototype, recordOf(cloning.value({ value: ownedPrototype })));
            assert.notStrictEqual(owned.prototype, ownedPrototype);
            assert.strictEqual(shared.prototype, sharedPrototype);
        });

        test('clones arrays with their length and holes', function () {
            const array = createArrayRecord(from, [ { value: 'first' }, 'hole', 'hole' ]);
            const clone = recordOf(createValueCloning(from, to, []).value({ value: array }));

            assert.strictEqual(clone.prototype, 'array');
            assert.deepStrictEqual(
                [ slotValue(clone, 'length'), slotValue(clone, '0') ],
                [ { value: 3 }, { value: 'first' } ]
            );
            assert.strictEqual(clone.ownSlot('1'), undefined);
            clone.defineSlot('4', dataSlot({ value: 'last' }));
            assert.deepStrictEqual(slotValue(clone, 'length'), { value: 5 });
        });

        test('clones an array-like record without a length as an empty array', function () {
            const clone = recordOf(
                createValueCloning(from, to, []).value({ value: createOrdinaryRecord(from, 'array') })
            );

            assert.deepStrictEqual(slotValue(clone, 'length'), { value: 0 });
        });

        test('clones collections with their entries and owned keys', function () {
            const key = createOrdinaryRecord(from, null);
            const sharedKey = createOrdinaryRecord({}, null);
            const collection = createCollectionRecord(from, 'Map');
            collection.defineEntry('name', { value: 1 });
            collection.defineEntry(key, { value: key });
            collection.defineEntry(sharedKey, undefined);
            const cloning = createValueCloning(from, to, []);
            const clone = recordOf(cloning.value({ value: collection }));

            assert.deepStrictEqual(clone.collectionEntries(), [
                [ 'name', { value: 1 } ],
                [ cloning.key(key), { value: cloning.key(key) } ],
                [ sharedKey, undefined ]
            ]);
        });

        test('clones a record that lists no own entries', function () {
            const record: AllocatedRecord = {
                ...createOrdinaryRecord(from, null),
                ownEntries() {
                    return undefined;
                }
            };
            const clone = recordOf(createValueCloning(from, to, []).value({ value: record }));

            assert.strictEqual(clone.allocation, to);
            assert.deepStrictEqual(clone.ownEntries(), []);
        });

        test('clones every alternative of a value', function () {
            const first = createOrdinaryRecord(from, null);
            const cloning = createValueCloning(from, to, []);
            const clone = cloning.value({ value: { alternatives: [ { value: first }, { value: 1 } ] } });

            assert.deepStrictEqual(clone, {
                value: { alternatives: [ cloning.value({ value: first }), { value: 1 } ] }
            });
        });
    });

    suite('closures and classes', function () {
        test('clones closures with their owned scope cells and function object', function () {
            const { closure: owned, scope } = ownedIdentities();
            const declaration = owned.closure;
            const lexicalThis = { value: createOrdinaryRecord(from, null) };
            const clone = closureOf(
                createValueCloning(from, to, []).value(createClosureValue(declaration, scope, lexicalThis, from))
            );

            assert.partialDeepStrictEqual(clone, {
                closure: declaration,
                bound: undefined,
                object: { allocation: to }
            });
            assert.partialDeepStrictEqual(clone.scope.get(declaration), {
                value: { value: 1 },
                allocation: to,
                writable: true
            });
            assert.strictEqual(recordOf(clone.lexicalThis).allocation, to);
            const prototype = recordOf(slotValue(clone.object, 'prototype'));
            assert.strictEqual(closureOf(slotValue(prototype, 'constructor')), clone);
        });

        test('shares the cells and scopes the source allocation does not own', function () {
            const { closure } = ownedIdentities();
            const shared = readOnlyBinding({ value: 2 }, {});
            const scope = scopeWith(closure.closure, shared);
            const withOwnedCell = scope.fork();
            withOwnedCell.set(closure.closure.getParentOrThrow(), writableBinding({ value: 1 }, from));
            const cloning = createValueCloning(from, to, []);
            const sharedScopeClone = closureOf(cloning.value({ value: { ...closure, scope } }));
            const ownedScopeClone = closureOf(cloning.value({ value: { ...closure, scope: withOwnedCell } }));

            assert.deepStrictEqual(
                [ sharedScopeClone.scope === scope, ownedScopeClone.scope === withOwnedCell ],
                [ true, false ]
            );
            assert.strictEqual(ownedScopeClone.scope.get(closure.closure), shared);
        });

        test('clones the bound receiver and arguments of a bound closure', function () {
            const declaration = exampleDeclaration().getFunctionOrThrow('example');
            const target = createClosureValue(declaration, createLocalScope(new Map()), undefined, {});
            const receiver: AbstractValue = { value: createOrdinaryRecord(from, null) };
            const slots = { name: { value: 'bound example' }, length: { value: 0 } };
            const bound = createBoundClosureValue(
                target.value,
                { thisValue: receiver, values: [ receiver ] },
                slots,
                from
            );
            const cloning = createValueCloning(from, to, []);
            const clone = closureOf(cloning.value(bound));

            assert.deepStrictEqual(clone.bound, {
                thisValue: cloning.value(receiver),
                values: [ cloning.value(receiver) ]
            });
        });

        test('keeps closures and classes that the source allocation does not own', function () {
            const { closure, classValue } = ownedIdentities();
            const sharedClosure = { ...closure, object: createOrdinaryRecord({}, 'function') };
            const sharedClass = { ...classValue, object: createOrdinaryRecord({}, 'function') };
            const cloning = createValueCloning(from, to, []);

            assert.strictEqual(cloning.value({ value: sharedClosure }).value, sharedClosure);
            assert.strictEqual(cloning.value({ value: sharedClass }).value, sharedClass);
        });

        test('clones owned classes with their scope, parent and object', function () {
            const { classValue } = ownedIdentities();
            const parent: AbstractValue = { value: createOrdinaryRecord(from, 'function') };
            const cloning = createValueCloning(from, to, []);
            const clone = cloning.value({ value: { ...classValue, parent } }).value as ClassValue;

            assert.partialDeepStrictEqual(clone, { classNode: classValue.classNode, object: { allocation: to } });
            assert.strictEqual(recordOf(clone.parent), recordOf(cloning.value(parent)));
            assert.notStrictEqual(clone.scope, classValue.scope);
        });
    });

    suite('identities', function () {
        test('maps every identity kind to a clone of the same kind', function () {
            const { identities } = ownedIdentities();
            const cloning = createValueCloning(from, to, []);
            const clones = identities.map(cloning.identity);

            assert.deepStrictEqual(
                clones.map(function ({ kind }) {
                    return kind;
                }),
                identities.map(function ({ kind }) {
                    return kind;
                })
            );
            assert.ok(clones.every(function (clone, index) {
                return clone.identity !== identities[index]?.identity;
            }));
        });

        test('maps seeded identities to their given counterparts', function () {
            const { identities } = ownedIdentities();
            const targets = ownedIdentities().identities;
            const cloning = createValueCloning(
                from,
                to,
                identities.map(function (identity, index) {
                    return [ identity, assertPresent(targets[index]) ] as const;
                })
            );

            assert.deepStrictEqual(identities.map(cloning.identity), targets);
        });

        test('rejects seeds whose identity kinds differ', function () {
            for (const [ original, other ] of mismatchedPairs(ownedIdentities().identities)) {
                assert.throws(function () {
                    createValueCloning(from, to, [ [ original, other ] ]);
                }, { message: `Cannot map a ${original.kind} to a ${other.kind}` });
            }
        });

        test('clones data and accessor slots and record keys on their own', function () {
            const owned = { value: createOrdinaryRecord(from, null) };
            const cloning = createValueCloning(from, to, []);
            const dataClone = cloning.slot(dataSlot(owned));
            const accessorClone = cloning.slot(accessorSlot(undefined, owned));

            assert.strictEqual(recordOf(dataClone.value).allocation, to);
            assert.strictEqual(recordOf(accessorClone.setter).allocation, to);
            assert.strictEqual(cloning.key('name'), 'name');
        });

        test('recognizes record keys', function () {
            assert.deepStrictEqual([ createOrdinaryRecord(from, null), null, 'name', 1 ].map(isRecordKey), [
                true,
                false,
                false,
                false
            ]);
        });
    });
});
