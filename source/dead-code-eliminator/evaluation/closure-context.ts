import { Node as TypeScriptMorphNode, type CallExpression, type Expression } from 'ts-morph';
import { builderCallIsPure } from '../liveness/builder-return.ts';
import { unwrapExpression } from '../expression-unwrapping.ts';
import { opaqueResult, type AbstractValue, type Closure } from './abstract-value.ts';
import { isPackageSource } from './package-export.ts';
import { readProperty } from './object-model.ts';
import { evaluateMemberAccess } from './property-key-evaluation.ts';
import { bindingReference, type EvaluationContext } from './evaluation-context.ts';
import { evaluationEnvironmentOf } from './evaluation-environment.ts';

export function closureContext(
    closure: Closure,
    site: TypeScriptMorphNode,
    context: EvaluationContext
): EvaluationContext {
    const source = closure.closure.getSourceFile();
    if (source === site.getSourceFile()) {
        return context;
    }
    const module = evaluationEnvironmentOf(source).packageModule(source);
    return { ...context, readConstant: module.readConstant, call: module.call };
}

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

export function callsLocalBinding(call: CallExpression, context: EvaluationContext): boolean {
    return bindingReference(unwrapExpression(call.getExpression()), context) !== undefined;
}
