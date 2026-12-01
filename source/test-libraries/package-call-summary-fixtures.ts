import { SyntaxKind, type CallExpression, type SourceFile } from 'ts-morph';
import type { AbstractValue, Closure } from '../dead-code-eliminator/evaluation/abstract-value.ts';
import { createCallEvaluator } from '../dead-code-eliminator/evaluation/callee-evaluation.ts';
import {
    writableBinding,
    createLocalScope,
    type EvaluationContext
} from '../dead-code-eliminator/evaluation/evaluation-context.ts';
import { createClosureValue } from '../dead-code-eliminator/evaluation/function-object.ts';
import { createOrdinaryRecord } from '../dead-code-eliminator/evaluation/object-model.ts';
import { createBoundedEvaluationContext } from './bounded-evaluation-context.ts';
import { createPackageBundle } from './package-evaluation-fixtures.ts';
import { createProject } from './typescript-project.ts';

export type Invoke = (context: EvaluationContext) => AbstractValue | undefined;
export type CountedInvoke = { readonly invoke: Invoke; readonly calls: () => number; };

const bundle = createPackageBundle({
    analyzed: 'all',
    bundle: { 'index.js': 'export function make() {}' },
    dependency: { 'index.js': 'export function make() {}\nSymbol();' },
    entry: 'index.js'
});

const packageSource: SourceFile = bundle.getProject().getSourceFileOrThrow(
    '/project/node_modules/color-lib/index.js'
);
const bundleSource: SourceFile = bundle;
export const shared = createOrdinaryRecord({}, null);

function closureIn(source: SourceFile): Closure {
    return createClosureValue(source.getFunctionOrThrow('make'), createLocalScope(new Map()), undefined, {}).value;
}

export function packageClosure(): Closure {
    const source = createProject().createSourceFile(
        '/project/node_modules/library/index.js',
        'export function make() {}'
    );
    return closureIn(source);
}

export function symbolPackageClosure(): Closure {
    return closureIn(packageSource);
}

export function bundleClosure(): Closure {
    return closureIn(bundleSource);
}

export function counted(run: Invoke): CountedInvoke {
    let calls = 0;
    return {
        invoke(context) {
            calls += 1;
            return run(context);
        },
        calls() {
            return calls;
        }
    };
}

export function root(overrides: Partial<EvaluationContext> = {}): EvaluationContext {
    return { ...createBoundedEvaluationContext(0, 1000), ...overrides };
}

export function freshRecord(context: EvaluationContext): AbstractValue {
    return { value: createOrdinaryRecord(context.allocation, null) };
}

export function symbolCreation(): Invoke {
    const symbolCall: CallExpression = packageSource.getFirstDescendantByKindOrThrow(SyntaxKind.CallExpression);
    return function (context) {
        const calling = { ...context, call: createCallEvaluator(packageSource)() };
        return calling.evaluate(symbolCall, calling);
    };
}

export function constantName(): Parameters<EvaluationContext['readConstant']>[0] {
    return packageSource.getFunctionOrThrow('make').getNameNodeOrThrow();
}

export function capturingClosure(
    declaration: Closure['closure'],
    captured: number,
    context: EvaluationContext
): Closure {
    const scope = createLocalScope(new Map());
    scope.set(declaration, writableBinding({ value: captured }, context.allocation));
    return createClosureValue(declaration, scope, undefined, context.allocation).value;
}
