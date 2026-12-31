import { Node as TypeScriptMorphNode, type CallExpression, type Expression } from 'ts-morph';
import { builderCallIsPure } from '../liveness/builder-return.ts';
import { unwrapExpression } from '../expression-unwrapping.ts';
import { isIntrinsicResult, opaqueResult, type AbstractValue, type Closure } from './abstract-value.ts';
import { applyIntrinsicFunction } from './intrinsic-function-call.ts';
import { isPackageSource } from './package-export.ts';
import { readProperty } from './object-model.ts';
import { evaluateMemberAccess } from './property-key-evaluation.ts';
import { bindingReference, type EvaluationContext, type Invocation } from './evaluation-context.ts';
import { nullishOf } from './value-outcome.ts';

export function annotatedPackageClosureValue(closure: Closure): AbstractValue | undefined {
    const declaration = closure.closure;
    const isAccessor = TypeScriptMorphNode.isGetAccessorDeclaration(declaration) ||
        TypeScriptMorphNode.isSetAccessorDeclaration(declaration);
    return !isAccessor && isPackageSource(declaration.getSourceFile()) && builderCallIsPure(declaration)
        ? opaqueResult('value')
        : undefined;
}

type ReceivedCallee = { readonly callee: AbstractValue; readonly thisValue: AbstractValue | undefined; };

function memberCallee(expression: Expression, context: EvaluationContext): ReceivedCallee | undefined {
    const access = evaluateMemberAccess(expression, context);
    if (access === undefined) {
        return undefined;
    }
    const callee = readProperty(access.receiver, access.key, expression, context);
    return callee === undefined ? undefined : { callee, thisValue: access.receiver };
}

export function receivedCallee(expression: Expression, context: EvaluationContext): ReceivedCallee | undefined {
    const unwrapped = unwrapExpression(expression);
    const member = memberCallee(unwrapped, context);
    if (member !== undefined) {
        return member;
    }
    const callee = context.evaluate(unwrapped, context);
    return callee === undefined ? undefined : { callee, thisValue: undefined };
}

function optionalCallBase(call: CallExpression): Expression | undefined {
    const callee = unwrapExpression(call.getExpression());
    if (call.hasQuestionDotToken()) {
        return callee;
    }
    const isOptionalMember = (TypeScriptMorphNode.isPropertyAccessExpression(callee) ||
        TypeScriptMorphNode.isElementAccessExpression(callee)) && callee.hasQuestionDotToken();
    return isOptionalMember ? unwrapExpression(callee.getExpression()) : undefined;
}

export function shortCircuitsOptionalCall(call: CallExpression, context: EvaluationContext): boolean {
    const base = optionalCallBase(call);
    const value = TypeScriptMorphNode.isIdentifier(base) ? context.evaluate(base, context) : undefined;
    return value !== undefined && nullishOf(value) === true;
}

export function callsLocalBinding(call: CallExpression, context: EvaluationContext): boolean {
    return bindingReference(unwrapExpression(call.getExpression()), context) !== undefined;
}

export function applyIntrinsicCallee(
    callee: AbstractValue,
    invocation: Invocation,
    context: EvaluationContext
): AbstractValue | undefined {
    return isIntrinsicResult(callee) ? applyIntrinsicFunction(callee.value.intrinsic, invocation, context) : undefined;
}
