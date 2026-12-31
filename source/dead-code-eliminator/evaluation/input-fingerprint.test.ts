import assert from 'node:assert';
import { suite, test } from 'mocha';
import { createProject } from '../../test-libraries/typescript-project.ts';
import {
    opaqueResult,
    accessorSlot,
    dataSlot,
    type AbstractValue,
    type AllocatedRecord,
    type Allocation,
    type BindingCell,
    type ClassValue,
    type ClosureResult,
    type PropertySlot
} from './abstract-value.ts';
import { readOnlyBinding, writableBinding, createLocalScope } from './evaluation-context.ts';
import { createBoundClosureValue, createClosureValue } from './function-object.ts';
import { createIdentityNumbering, fingerprintInputs } from './input-fingerprint.ts';
import { createArrayRecord, createCollectionRecord, createOrdinaryRecord } from './allocated-record.ts';
import type { IdentityNumbering } from './value-fingerprint.ts';

const fresh: Allocation = {};
const source = createProject().createSourceFile(
    'input.js',
    'function first() {}\nfunction second() {}\nclass First {}\nclass Second {}'
);
const symbol = Symbol('first');

type FingerprintFixtures = {
    readonly boundTarget: ClosureResult;
    readonly shared: AllocatedRecord;
    readonly otherShared: AllocatedRecord;
    readonly sharedCell: BindingCell;
    readonly otherSharedCell: BindingCell;
    readonly sharedClosures: readonly AbstractValue[];
    readonly sharedClasses: readonly AbstractValue[];
};

type FingerprintInputs = readonly (AbstractValue | undefined)[];
type Inputs = (fixtures: FingerprintFixtures) => FingerprintInputs;

function keyOf(inputs: FingerprintInputs, number: IdentityNumbering): string | undefined {
    return fingerprintInputs(inputs, fresh, number)?.key;
}

function record(slots: Readonly<Record<string, AbstractValue>>, prototype: 'object' | null = null): AbstractValue {
    const created = createOrdinaryRecord(fresh, prototype);
    for (const [ key, value ] of Object.entries(slots)) {
        created.defineSlot(key, dataSlot(value));
    }
    return { value: created };
}

function closure(name: 'first' | 'second', cellValue: AbstractValue): AbstractValue {
    const scope = createLocalScope(new Map());
    scope.set(source.getFunctionOrThrow(name), writableBinding(cellValue, fresh));
    return createClosureValue(source.getFunctionOrThrow(name), scope, undefined, fresh);
}

function classValue(name: 'First' | 'Second', parent: AbstractValue | undefined): AbstractValue {
    const value: ClassValue = {
        classNode: source.getClassOrThrow(name),
        scope: createLocalScope(new Map()),
        parent,
        object: createOrdinaryRecord(fresh, 'function'),
        instanceFields: []
    };
    return { value };
}

function sharedChildren(): readonly AbstractValue[] {
    const child = record({});
    return [ record({ first: child, second: child }) ];
}

function collection(key: 'key' | 'record', value: number): AbstractValue {
    const created = createCollectionRecord(fresh, 'Map');
    created.defineEntry(key === 'key' ? 'key' : createOrdinaryRecord(fresh, null), { value });
    return { value: created };
}

function recordWithSlot(slot: PropertySlot): AllocatedRecord {
    const created = createOrdinaryRecord(fresh, null);
    created.defineSlot('value', slot);
    return created;
}

function boundClosure(fixtures: FingerprintFixtures, values: readonly AbstractValue[]): AbstractValue {
    const target = fixtures.boundTarget;
    const slots = { name: { value: 'bound first' }, length: { value: 0 } };
    return createBoundClosureValue(target.value, { thisValue: { value: fixtures.shared }, values }, slots, fresh);
}

const otherSource = createProject().createSourceFile('other.js', 'function first() {}');

function closureIn(file: typeof source): AbstractValue {
    return createClosureValue(file.getFunctionOrThrow('first'), createLocalScope(new Map()), undefined, fresh);
}

function closureWithCell(cell: BindingCell): AbstractValue {
    const scope = createLocalScope(new Map());
    scope.set(source.getFunctionOrThrow('first'), cell);
    return createClosureValue(source.getFunctionOrThrow('first'), scope, undefined, fresh);
}

function closureBinding(name: 'first' | 'second'): AbstractValue {
    const scope = createLocalScope(new Map());
    scope.set(source.getFunctionOrThrow(name), writableBinding({ value: 1 }, fresh));
    return createClosureValue(source.getFunctionOrThrow('first'), scope, undefined, fresh);
}

function sharedClass(object: AllocatedRecord): AbstractValue {
    const value: ClassValue = {
        classNode: source.getClassOrThrow('First'),
        scope: createLocalScope(new Map()),
        parent: undefined,
        object,
        instanceFields: []
    };
    return { value };
}

function collectionKeyed(key: AllocatedRecord | string): AbstractValue {
    const created = createCollectionRecord(fresh, 'Set');
    created.defineEntry(key, { value: 1 });
    return { value: created };
}

function createFingerprintFixtures(): FingerprintFixtures {
    const boundTarget = createClosureValue(
        source.getFunctionOrThrow('first'),
        createLocalScope(new Map()),
        undefined,
        {}
    );
    const sharedClassObject = createOrdinaryRecord({}, 'function');
    return {
        boundTarget,
        shared: createOrdinaryRecord({}, null),
        otherShared: createOrdinaryRecord({}, null),
        sharedCell: writableBinding({ value: 1 }, {}),
        otherSharedCell: writableBinding({ value: 1 }, {}),
        sharedClosures: [ { value: { ...boundTarget.value } }, { value: { ...boundTarget.value } } ],
        sharedClasses: [ sharedClass(sharedClassObject), sharedClass(sharedClassObject) ]
    };
}

const differences: readonly (readonly [string, Inputs, Inputs])[] = [
    [ 'primitive types', function () {
        return [ { value: 1 } ];
    }, function () {
        return [ { value: '1' } ];
    } ],
    [ 'signed zeros', function () {
        return [ { value: 0 } ];
    }, function () {
        return [ { value: -0 } ];
    } ],
    [ 'null and undefined', function () {
        return [ { value: null } ];
    }, function () {
        return [ { value: undefined } ];
    } ],
    [ 'absent and undefined values', function () {
        return [ undefined ];
    }, function () {
        return [ { value: undefined } ];
    } ],
    [ 'shared identities', function (fixtures) {
        return [ { value: fixtures.shared } ];
    }, function (fixtures) {
        return [ { value: fixtures.otherShared } ];
    } ],
    [ 'shared and fresh records', function (fixtures) {
        return [ { value: fixtures.shared } ];
    }, function () {
        return [ record({}) ];
    } ],
    [ 'slot names', function () {
        return [ record({ first: { value: 1 } }) ];
    }, function () {
        return [ record({ second: { value: 1 } }) ];
    } ],
    [ 'slot values', function () {
        return [ record({ first: { value: 1 } }) ];
    }, function () {
        return [ record({ first: { value: 2 } }) ];
    } ],
    [ 'prototypes', function () {
        return [ record({}, 'object') ];
    }, function () {
        return [ record({}) ];
    } ],
    [
        'fresh prototypes',
        function () {
            return [ { value: createOrdinaryRecord(fresh, createOrdinaryRecord(fresh, null)) } ];
        },
        function (fixtures) {
            return [ { value: createOrdinaryRecord(fresh, fixtures.shared) } ];
        }
    ],
    [
        'slot attributes',
        function () {
            return [ { value: recordWithSlot(dataSlot({ value: 1 })) } ];
        },
        function () {
            return [ { value: recordWithSlot({ ...dataSlot({ value: 1 }), writable: false }) } ];
        }
    ],
    [
        'accessors',
        function () {
            return [ { value: recordWithSlot(accessorSlot({ value: 1 }, undefined)) } ];
        },
        function () {
            return [ { value: recordWithSlot(accessorSlot(undefined, { value: 1 })) } ];
        }
    ],
    [
        'collections',
        function () {
            return [ { value: createCollectionRecord(fresh, 'Map') } ];
        },
        function () {
            return [ { value: createCollectionRecord(fresh, 'Set') } ];
        }
    ],
    [ 'collection keys', function () {
        return [ collection('key', 1) ];
    }, function () {
        return [ collection('record', 1) ];
    } ],
    [ 'collection values', function () {
        return [ collection('key', 1) ];
    }, function () {
        return [ collection('key', 2) ];
    } ],
    [
        'arrays and records',
        function () {
            return [ { value: createArrayRecord(fresh, []) } ];
        },
        function () {
            return [ record({ length: { value: 0 } }) ];
        }
    ],
    [ 'shared and distinct children', sharedChildren, function () {
        return [ record({ first: record({}), second: record({}) }) ];
    } ],
    [ 'closure declarations', function () {
        return [ closure('first', { value: 1 }) ];
    }, function () {
        return [ closure('second', { value: 1 }) ];
    } ],
    [ 'captured values', function () {
        return [ closure('first', { value: 1 }) ];
    }, function () {
        return [ closure('first', { value: 2 }) ];
    } ],
    [
        'captured cells',
        function () {
            return [ closure('first', { value: 1 }) ];
        },
        function () {
            return [
                createClosureValue(source.getFunctionOrThrow('first'), createLocalScope(new Map()), undefined, fresh)
            ];
        }
    ],
    [
        'lexical receivers',
        function () {
            return [
                createClosureValue(source.getFunctionOrThrow('first'), createLocalScope(new Map()), { value: 1 }, fresh)
            ];
        },
        function () {
            return [
                createClosureValue(source.getFunctionOrThrow('first'), createLocalScope(new Map()), undefined, fresh)
            ];
        }
    ],
    [ 'bound arguments', function (fixtures) {
        return [ boundClosure(fixtures, [ { value: 1 } ]) ];
    }, function (fixtures) {
        return [ boundClosure(fixtures, []) ];
    } ],
    [ 'bound values', function (fixtures) {
        return [ boundClosure(fixtures, [ { value: 1 } ]) ];
    }, function (fixtures) {
        return [ boundClosure(fixtures, [ { value: 2 } ]) ];
    } ],
    [ 'class declarations', function () {
        return [ classValue('First', undefined) ];
    }, function () {
        return [ classValue('Second', undefined) ];
    } ],
    [ 'class parents', function () {
        return [ classValue('First', undefined) ];
    }, function (fixtures) {
        return [ classValue('First', { value: fixtures.shared }) ];
    } ],
    [ 'alternatives', function () {
        return [ { value: { alternatives: [ { value: 1 }, { value: 2 } ] } } ];
    }, function () {
        return [ { value: 1 } ];
    } ],
    [
        'intrinsics',
        function () {
            return [ { value: { intrinsic: 'Math', kind: 'object' } } ];
        },
        function () {
            return [ { value: { intrinsic: 'JSON', kind: 'object' } } ];
        }
    ],
    [ 'symbols', function () {
        return [ { value: symbol } ];
    }, function () {
        return [ { value: Symbol('first') } ];
    } ],
    [ 'opaque values', function () {
        return [ opaqueResult('value') ];
    }, function () {
        return [ opaqueResult('object') ];
    } ],
    [ 'shared cells', function (fixtures) {
        return [ closureWithCell(fixtures.sharedCell) ];
    }, function (fixtures) {
        return [ closureWithCell(fixtures.otherSharedCell) ];
    } ],
    [
        'cell writability',
        function () {
            return [ closureWithCell(writableBinding({ value: 1 }, fresh)) ];
        },
        function () {
            return [ closureWithCell(readOnlyBinding({ value: 1 }, fresh)) ];
        }
    ],
    [ 'binding declarations', function () {
        return [ closureBinding('first') ];
    }, function () {
        return [ closureBinding('second') ];
    } ],
    [ 'same named functions of different files', function () {
        return [ closureIn(source) ];
    }, function () {
        return [ closureIn(otherSource) ];
    } ],
    [ 'shared closures', function (fixtures) {
        return [ fixtures.sharedClosures[0] ];
    }, function (fixtures) {
        return [ fixtures.sharedClosures[1] ];
    } ],
    [ 'shared classes', function (fixtures) {
        return [ fixtures.sharedClasses[0] ];
    }, function (fixtures) {
        return [ fixtures.sharedClasses[1] ];
    } ],
    [ 'primitive collection keys', function () {
        return [ collectionKeyed('first') ];
    }, function () {
        return [ collectionKeyed('second') ];
    } ],
    [
        'record collection keys',
        function () {
            return [ collectionKeyed(createOrdinaryRecord(fresh, null)) ];
        },
        function () {
            return [ collectionKeyed(createOrdinaryRecord(fresh, 'object')) ];
        }
    ]
];

suite('input fingerprint', function () {
    for (const [ name, first, second ] of differences) {
        test(`tells apart ${name}`, function () {
            const number = createIdentityNumbering();

            const fixtures = createFingerprintFixtures();
            assert.notStrictEqual(keyOf(first(fixtures), number), keyOf(second(fixtures), number));
            assert.strictEqual(keyOf(first(fixtures), number), keyOf(first(fixtures), number));
        });
    }

    test('lists the fresh identities of the inputs in visit order', function () {
        const child = createOrdinaryRecord(fresh, null);
        const parent = createOrdinaryRecord(fresh, null);
        parent.defineSlot('child', dataSlot({ value: child }));
        parent.defineSlot('again', dataSlot({ value: child }));
        const shared = createOrdinaryRecord({}, null);
        const fingerprint = fingerprintInputs(
            [ { value: parent }, { value: shared } ],
            fresh,
            createIdentityNumbering()
        );

        assert.deepStrictEqual(fingerprint?.identities, [
            { kind: 'record', identity: parent },
            { kind: 'record', identity: child }
        ]);
    });

    test('lists cells, scopes, closures and classes as fresh identities', function () {
        const captured = closure('first', { value: 1 });
        const created = classValue('First', undefined);
        const fingerprint = fingerprintInputs([ captured, created ], fresh, createIdentityNumbering());

        assert.deepStrictEqual(
            fingerprint?.identities.map(function ({ kind }) {
                return kind;
            }),
            [
                'closure',
                'scope',
                'cell',
                'record',
                'record',
                'class',
                'scope',
                'record'
            ]
        );
    });

    test('shares the numbering of identities between fingerprints', function () {
        const number = createIdentityNumbering();
        const shared = createOrdinaryRecord({}, null);
        const otherShared = createOrdinaryRecord({}, null);
        const first = keyOf([ { value: shared }, { value: otherShared } ], number);

        assert.strictEqual(keyOf([ { value: shared }, { value: otherShared } ], number), first);
        assert.notStrictEqual(keyOf([ { value: otherShared }, { value: shared } ], number), first);
        assert.deepStrictEqual([ number(shared), number(otherShared), number(symbol) ], [ 0, 1, 2 ]);
    });

    test('gives up on inputs with more than 256 fresh identities', function () {
        const keys = [ 255, 256 ].map(function (length) {
            const elements = Array.from({ length }, function () {
                return { value: createOrdinaryRecord(fresh, null) };
            });
            return fingerprintInputs(
                [ { value: createArrayRecord(fresh, elements) } ],
                fresh,
                createIdentityNumbering()
            );
        });

        assert.deepStrictEqual(
            keys.map(function (fingerprint) {
                return fingerprint?.identities.length;
            }),
            [ 256, undefined ]
        );
    });

    test('encodes primitives, absent values and back references exactly', function () {
        const child = record({});
        const parent = record({ first: child, second: child });
        const primitives = [ null, undefined, -0, 0, 1n, true, 'text' ].map(function (value) {
            return { value };
        });
        const number = createIdentityNumbering();

        assert.strictEqual(
            fingerprintInputs([ ...primitives, undefined ], fresh, number)?.key,
            [
                'values:1',
                'object:null',
                'values:1',
                'undefined:undefined',
                'values:1',
                'number:-0',
                'values:1',
                'number:0',
                'values:1',
                'bigint:1',
                'values:1',
                'boolean:true',
                'values:1',
                'string:text',
                'absent'
            ]
                .join('\0')
        );
        assert.strictEqual(
            fingerprintInputs([ parent ], fresh, number)?.key,
            [
                'values:1',
                'visit',
                'prototype:null',
                'slot:first',
                'data:true:true:true',
                'values:1',
                'visit',
                'prototype:null',
                'absent',
                'absent',
                'slot:second',
                'data:true:true:true',
                'values:1',
                '#1',
                'absent',
                'absent'
            ]
                .join('\0')
        );
    });

    test('fingerprints records that list no own entries', function () {
        const unlisted = {
            ...createOrdinaryRecord(fresh, null),
            ownEntries() {
                return undefined;
            }
        };

        assert.strictEqual(
            fingerprintInputs([ { value: unlisted } ], fresh, createIdentityNumbering())?.key,
            [ 'values:1', 'visit', 'prototype:null' ].join('\0')
        );
    });
});
