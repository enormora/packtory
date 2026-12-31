import { SyntaxKind } from 'ts-morph';
import { describe, expect, test } from 'tstyche';
import { evaluatePrimitiveBinary } from './primitive-operators.ts';

describe('primitive binary operators', function () {
    test('accept primitive operands only', function () {
        expect(evaluatePrimitiveBinary).type.toBeCallableWith(SyntaxKind.PlusToken, true, undefined);
        expect(evaluatePrimitiveBinary).type.not.toBeCallableWith(SyntaxKind.PlusToken, Symbol('key'), 'text');
        expect(evaluatePrimitiveBinary).type.not.toBeCallableWith(SyntaxKind.PlusToken, 'text', {});
    });
});
