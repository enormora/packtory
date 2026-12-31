import type { Identifier, PropertyAccessExpression } from 'ts-morph';
import type { AbstractValue } from './abstract-value.ts';
import type { EvaluationContext } from './evaluation-context.ts';
import { packageIdentifierValue } from './package-import-value.ts';
import { contextFreeIdentifierValue } from './context-free-identifier.ts';
import { bindingReference } from './binding-reference.ts';
import { importedMemberValue } from './imported-value.ts';
import { recordPropertyReference } from './record-evaluation.ts';
import { evaluateStringLength } from './string-method-call.ts';

function scopedValue(identifier: Identifier, context: EvaluationContext): AbstractValue | undefined {
    return bindingReference(identifier, context)?.value ?? context.readConstant(identifier);
}

function interpretedPackageBinding(identifier: Identifier, context: EvaluationContext): AbstractValue | undefined {
    return context.interpretPackages ? packageIdentifierValue(identifier) : undefined;
}

export function evaluateIdentifier(identifier: Identifier, context: EvaluationContext): AbstractValue | undefined {
    return scopedValue(identifier, context) ?? interpretedPackageBinding(identifier, context) ??
        contextFreeIdentifierValue(identifier);
}

export function evaluateMember(
    access: PropertyAccessExpression,
    context: EvaluationContext
): AbstractValue | undefined {
    return recordPropertyReference(access, context)?.value ?? evaluateStringLength(access, context) ??
        importedMemberValue(access, context);
}
