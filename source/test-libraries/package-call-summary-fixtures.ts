import { SyntaxKind, type CallExpression, type SourceFile } from 'ts-morph';
import type { AbstractValue, Closure } from '../dead-code-eliminator/evaluation/abstract-value.ts';
import { createCallEvaluator } from '../dead-code-eliminator/evaluation/callee-evaluation.ts';
import type { EvaluationContext } from '../dead-code-eliminator/evaluation/evaluation-context.ts';
import { createClosureValue } from '../dead-code-eliminator/evaluation/function-object.ts';
import { createOrdinaryRecord } from '../dead-code-eliminator/evaluation/allocated-record.ts';
import { writableBinding, createLocalScope } from '../dead-code-eliminator/evaluation/local-scope.ts';
import { createBoundedEvaluationContext } from './bounded-evaluation-context.ts';
import { createPackageBundle } from './package-evaluation-fixtures.ts';
import { createProject } from './typescript-project.ts';

export type Invoke = (context: EvaluationContext) => AbstractValue | undefined;
export type CountedInvoke = { readonly invoke: Invoke; readonly calls: () => number; };

type PackageCallSources = { readonly bundle: SourceFile; readonly dependency: SourceFile; };

export function createPackageCallSources(): PackageCallSources {
    const bundle = createPackageBundle({
        analyzed: 'all',
        bundle: { 'index.js': 'export function make() {}' },
        dependency: { 'index.js': 'export function make() {}\nSymbol();' },
        entry: 'index.js'
    });
    return {
        bundle,
        dependency: bundle.getProject().getSourceFileOrThrow('/project/node_modules/color-lib/index.js')
    };
}

export function closureIn(source: SourceFile): Closure {
    return createClosureValue(source.getFunctionOrThrow('make'), createLocalScope(new Map()), undefined, {}).value;
}

export function packageClosure(): Closure {
    const source = createProject().createSourceFile(
        '/project/node_modules/library/index.js',
        'export function make() {}'
    );
    return closureIn(source);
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

export function symbolCreation(packageSource: SourceFile): Invoke {
    const symbolCall: CallExpression = packageSource.getFirstDescendantByKindOrThrow(SyntaxKind.CallExpression);
    return function (context) {
        const calling = { ...context, call: createCallEvaluator(packageSource)() };
        return calling.evaluate(symbolCall, calling);
    };
}

export function constantName(packageSource: SourceFile): Parameters<EvaluationContext['readConstant']>[0] {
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
