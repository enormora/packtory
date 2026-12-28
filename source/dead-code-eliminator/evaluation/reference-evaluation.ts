import type { Expression, Identifier, PropertyAccessExpression } from 'ts-morph';
import type { AbstractValue } from './abstract-value.ts';
import { declaredBindingValue } from './declared-binding-read.ts';
import { bindingReference, createEvaluationBudget, type EvaluationContext } from './evaluation-context.ts';
import { importedMemberValue } from './imported-value.ts';
import { iterableArrayBindingValue } from './constant-shape.ts';
import { recordPropertyReference } from './record-evaluation.ts';
import { evaluateStringLength } from './string-method-call.ts';
import { globalValue } from './global-object.ts';
import { packageIdentifierValue, readsPackageImport } from './package-import-value.ts';

const packageInterpretationSteps = 100_000;

function scopedValue(identifier: Identifier, context: EvaluationContext): AbstractValue | undefined {
    return bindingReference(identifier, context)?.value ?? context.readConstant(identifier);
}

function interpretedPackageBinding(identifier: Identifier, context: EvaluationContext): AbstractValue | undefined {
    return context.interpretPackages ? packageIdentifierValue(identifier) : undefined;
}

export function evaluateIdentifier(identifier: Identifier, context: EvaluationContext): AbstractValue | undefined {
    return scopedValue(identifier, context) ?? interpretedPackageBinding(identifier, context) ??
        globalValue(identifier) ?? iterableArrayBindingValue(identifier) ?? declaredBindingValue(identifier);
}

export function packageInterpretationValue(
    node: Expression,
    context: EvaluationContext,
    evaluate: (node: Expression, context: EvaluationContext) => AbstractValue | undefined
): AbstractValue | undefined {
    if (context.interpretPackages || !context.mayInterpretPackages || !readsPackageImport(node)) {
        return undefined;
    }
    return evaluate(node, {
        ...context,
        interpretPackages: true,
        consume: createEvaluationBudget(packageInterpretationSteps)
    });
}

export function evaluateMember(
    access: PropertyAccessExpression,
    context: EvaluationContext
): AbstractValue | undefined {
    return recordPropertyReference(access, context)?.value ?? evaluateStringLength(access, context) ??
        importedMemberValue(access, context);
}
