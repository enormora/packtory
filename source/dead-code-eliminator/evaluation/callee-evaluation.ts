import {
    Node as TypeScriptMorphNode,
    type CallExpression,
    type ParameterDeclaration,
    type SourceFile
} from 'ts-morph';
import { isDefined } from 'remeda';
import { hasDynamicScope } from '../dynamic-scope.ts';
import {
    annotatedPackageClosureValue,
    applyIntrinsicCallee,
    callsLocalBinding,
    receivedCallee
} from './closure-context.ts';
import {
    distributedArguments,
    distributedResult,
    isClosureResult,
    isPrimitiveResult,
    primitiveResult,
    type AbstractValue,
    type Closure,
    type LocalScope
} from './abstract-value.ts';
import {
    createCallTargetResolver,
    parameterBindingIsStable,
    runtimeParameters,
    sourceIsStrict,
    type CallTargetResolver,
    type ExecutableFunction,
    type LocalFunction
} from './call-target.ts';
import {
    createLocalScope,
    maximumEvaluationDepth,
    type Completion,
    type EvaluationContext,
    type Invocation,
    writableBinding
} from './evaluation-context.ts';
import { evaluated, type EvaluatedValue, type PrimitiveValue } from './primitive-value.ts';
import { initializeHoistedLocals } from './hoisted-locals.ts';
import { annotatedCallValue, nonLocalCallValue } from './opaque-call.ts';

type CalleeEvaluation = (
    target: LocalFunction,
    argumentValues: readonly AbstractValue[],
    context: EvaluationContext
) => AbstractValue | undefined;

const evaluatingCall = Symbol('Evaluating call');

type NumberIdentity = (value: number) => bigint;
export type CallFrame = { readonly scope: LocalScope; readonly thisValue: AbstractValue | undefined; };
type CallResults = {
    readonly argument: (value: PrimitiveValue) => CallResults;
    readonly evaluate: (invoke: () => AbstractValue | undefined) => AbstractValue | undefined;
};

function createNumberIdentity(): NumberIdentity {
    const encoded = new DataView(new ArrayBuffer(Float64Array.BYTES_PER_ELEMENT));
    return function (value) {
        encoded.setFloat64(0, value);
        return encoded.getBigUint64(0);
    };
}

function bindParameter(parameter: ParameterDeclaration, value: AbstractValue, context: EvaluationContext): boolean {
    if (
        !TypeScriptMorphNode.isIdentifier(parameter.getNameNode()) || parameter.isRestParameter() ||
        parameter.getInitializer() !== undefined || !parameterBindingIsStable(parameter)
    ) {
        return false;
    }
    context.locals.set(parameter, writableBinding(value, context.allocation));
    return true;
}

function bindParameters(
    target: ExecutableFunction,
    values: readonly AbstractValue[],
    context: EvaluationContext
): boolean {
    return runtimeParameters(target).every(function (parameter, index) {
        return bindParameter(parameter, values[index] ?? evaluated(undefined), context);
    });
}

function completionValue(completion: Completion | undefined): AbstractValue | undefined {
    if (completion === undefined) {
        return undefined;
    }
    if (completion.type === 'return') {
        return completion.value;
    }
    return completion.type === 'normal' ? evaluated(undefined) : undefined;
}

export function evaluateFunctionBody(
    target: ExecutableFunction,
    context: EvaluationContext
): AbstractValue | undefined {
    if (!initializeHoistedLocals(target, context)) {
        return undefined;
    }
    const body = target.getBody();
    if (!TypeScriptMorphNode.isBlock(body)) {
        return TypeScriptMorphNode.isExpression(body) ? context.evaluate(body, context) : undefined;
    }
    return completionValue(context.execute(body, context));
}

export function evaluateFunctionInScope(
    target: ExecutableFunction,
    values: readonly AbstractValue[],
    context: EvaluationContext,
    frame: CallFrame
): AbstractValue | undefined {
    const local = { ...context, locals: frame.scope, depth: context.depth + 1, thisValue: frame.thisValue };
    return bindParameters(target, values, local)
        ? evaluateFunctionBody(target, local)
        : undefined;
}

function plainCallThis(target: ExecutableFunction, context: EvaluationContext): AbstractValue | undefined {
    if (TypeScriptMorphNode.isArrowFunction(target)) {
        return context.thisValue;
    }
    return sourceIsStrict(target.getSourceFile()) ? evaluated(undefined) : undefined;
}

export function evaluateFunctionCall(
    target: LocalFunction,
    values: readonly AbstractValue[],
    context: EvaluationContext
): AbstractValue | undefined {
    return evaluateFunctionInScope(target, values, context, {
        scope: createLocalScope(new Map()),
        thisValue: plainCallThis(target, context)
    });
}

function primitiveArguments(values: readonly AbstractValue[]): readonly PrimitiveValue[] | undefined {
    return values.every(isPrimitiveResult)
        ? values.map(function (value) {
            return value.value;
        })
        : undefined;
}

function createCallResults(numberIdentity: NumberIdentity): CallResults {
    const numericArguments = new Map<PrimitiveValue, CallResults>();
    const primitiveArgumentsByValue = new Map<PrimitiveValue, CallResults>();
    let result: EvaluatedValue | typeof evaluatingCall | null = null;
    function evaluateAndCache(invoke: () => AbstractValue | undefined): AbstractValue | undefined {
        const value = invoke();
        result = primitiveResult(value) ?? null;
        return value;
    }

    return {
        argument(value) {
            const numeric = typeof value === 'number';
            const argumentsToEvaluate = numeric ? numericArguments : primitiveArgumentsByValue;
            const key = numeric ? numberIdentity(value) : value;
            const cached = argumentsToEvaluate.get(key);
            if (cached !== undefined) {
                return cached;
            }
            const next = createCallResults(numberIdentity);
            argumentsToEvaluate.set(key, next);
            return next;
        },
        evaluate(invoke) {
            if (result !== null) {
                return result === evaluatingCall ? undefined : result;
            }
            result = evaluatingCall;
            try {
                return evaluateAndCache(invoke);
            } catch (error: unknown) {
                result = null;
                throw error;
            }
        }
    };
}

function createCalleeEvaluation(): CalleeEvaluation {
    const functions = new WeakMap<LocalFunction, CallResults>();
    const numberIdentity = createNumberIdentity();
    return function (target, values, context) {
        const invoke = function (): AbstractValue | undefined {
            return evaluateFunctionCall(target, values, context);
        };
        const argumentsToEvaluate = primitiveArguments(values);
        if (argumentsToEvaluate === undefined) {
            return invoke();
        }
        const root = functions.get(target) ?? createCallResults(numberIdentity);
        functions.set(target, root);
        return argumentsToEvaluate
            .reduce(function (current, value) {
                return current.argument(value);
            }, root)
            .evaluate(invoke);
    };
}

export function functionIsSynchronous(target: ExecutableFunction): boolean {
    if (
        TypeScriptMorphNode.isGetAccessorDeclaration(target) || TypeScriptMorphNode.isSetAccessorDeclaration(target) ||
        TypeScriptMorphNode.isConstructorDeclaration(target)
    ) {
        return true;
    }
    return !target.isAsync() && (TypeScriptMorphNode.isArrowFunction(target) || !target.isGenerator());
}

function closureIsCallable(closure: ExecutableFunction): boolean {
    return functionIsSynchronous(closure) && !hasDynamicScope(closure.getSourceFile());
}

function closureThis(closure: Closure, thisValue: AbstractValue | undefined): AbstractValue | undefined {
    if (TypeScriptMorphNode.isArrowFunction(closure.closure)) {
        return closure.lexicalThis;
    }
    const received = closure.bound === undefined ? thisValue : closure.bound.thisValue;
    return received ?? (sourceIsStrict(closure.closure.getSourceFile()) ? evaluated(undefined) : undefined);
}

function evaluateClosureCall(
    closure: Closure,
    invocation: Invocation,
    context: EvaluationContext
): AbstractValue | undefined {
    return closureIsCallable(closure.closure)
        ? evaluateFunctionInScope(closure.closure, [ ...closure.bound?.values ?? [], ...invocation.values ], context, {
            scope: closure.scope.fork(),
            thisValue: closureThis(closure, invocation.thisValue)
        })
        : undefined;
}

export const applyFunction: EvaluationContext['apply'] = function (invocation, context) {
    return distributedResult(invocation.callee, function (alternative) {
        if (!isClosureResult(alternative)) {
            return applyIntrinsicCallee(alternative, invocation, context);
        }
        return evaluateClosureCall(alternative.value, invocation, context) ??
            annotatedPackageClosureValue(alternative.value);
    });
};

function calleeValueCall(
    call: CallExpression,
    values: readonly AbstractValue[],
    context: EvaluationContext
): AbstractValue | undefined {
    const target = receivedCallee(call.getExpression(), context);
    const closureValue = target === undefined
        ? undefined
        : applyFunction({ callee: target.callee, thisValue: target.thisValue, values, site: call }, context);
    return closureValue ?? nonLocalCallValue(call, values, context);
}

function evaluateCall(
    call: CallExpression,
    context: EvaluationContext,
    resolveTarget: CallTargetResolver,
    evaluateResult: CalleeEvaluation
): AbstractValue | undefined {
    if (context.depth >= maximumEvaluationDepth) {
        return undefined;
    }
    const values = call.getArguments().map(function (argument) {
        return context.evaluate(argument, context);
    });
    if (!values.every(isDefined)) {
        return undefined;
    }
    const target = callsLocalBinding(call, context) ? undefined : resolveTarget(call);
    return distributedArguments(values, function (argumentValues) {
        return target === undefined
            ? calleeValueCall(call, argumentValues, context)
            : evaluateResult(target, argumentValues, context) ?? annotatedCallValue(call);
    });
}

export function createCallEvaluator(sourceFile: SourceFile): () => EvaluationContext['call'] {
    const resolveTarget = createCallTargetResolver(sourceFile, functionIsSynchronous);
    return function () {
        const evaluateResult = createCalleeEvaluation();
        return function (call, context) {
            return evaluateCall(call, context, resolveTarget, evaluateResult);
        };
    };
}
