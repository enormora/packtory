import { describe, expect, test } from 'tstyche';
import type { SourceTextEdit } from '../../source-transformation/text-edits.ts';
import type { UnreachableStatementPreparation } from './unreachable-statements.ts';

type AppliedEdits = Parameters<UnreachableStatementPreparation['applyEdits']>[0];

describe('unreachable statement edits', function () {
    test('are applied only when there is at least one', function () {
        expect<AppliedEdits>().type.toBeAssignableFrom<readonly [SourceTextEdit]>();
        expect<AppliedEdits>().type.not.toBeAssignableFrom<readonly []>();
        expect<AppliedEdits>().type.not.toBeAssignableFrom<readonly SourceTextEdit[]>();
    });
});
