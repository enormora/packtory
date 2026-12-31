import type { ObjectLiteralExpression } from 'ts-morph';
import { isSpreadSafeObjectResult, opaqueResult, type AbstractValue } from './abstract-value.ts';
import { maximumEvaluationDepth, type EvaluationContext } from './evaluation-context.ts';
import { evaluateRecordLayout, type MemberEntry } from './record-entries.ts';
import { createOrdinaryRecord } from './allocated-record.ts';
import { defineMember } from './record-member-definition.ts';

function spreadObjectShape(members: readonly MemberEntry[]): AbstractValue | undefined {
    const safe = members.every(function (entry) {
        return entry.kind !== 'spread' || isSpreadSafeObjectResult(entry.value);
    });
    if (!safe) {
        return undefined;
    }
    const hasAccessors = members.some(function isAccessorEntry(entry) {
        return entry.kind === 'getter' || entry.kind === 'setter';
    });
    return opaqueResult(hasAccessors ? 'value' : 'object');
}

export function allocateRecord(object: ObjectLiteralExpression, context: EvaluationContext): AbstractValue | undefined {
    if (context.depth >= maximumEvaluationDepth) {
        return undefined;
    }
    const local = { ...context, depth: context.depth + 1 };
    const layout = evaluateRecordLayout(object, local);
    if (layout === undefined || layout.prototype === 'invalid') {
        return undefined;
    }
    const record = createOrdinaryRecord(context.allocation, layout.prototype);
    const complete = layout.members.every(function (entry) {
        return defineMember(record, entry, object, local);
    });
    return complete ? { value: record } : spreadObjectShape(layout.members);
}
