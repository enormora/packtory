import { SyntaxKind, type SourceFile, type VariableDeclaration } from 'ts-morph';
import { opaqueResult, type AbstractValue } from './abstract-value.ts';
import { createCallEvaluator } from './callee-evaluation.ts';
import { declarationOf, type EvaluationContext } from './evaluation-context.ts';
import type { PackageModule } from './evaluation-environment.ts';
import { intrinsicUndefinedValue } from './global-reference.ts';
import { constantBinding } from './imported-constant.ts';
import { createEvaluationContext } from './local-call.ts';
import { sourceIsEvaluable } from './evaluable-source.ts';
import { shareableConstantValue } from './shareable-constant.ts';

function createPackageModule(source: SourceFile): PackageModule {
    const sourceIsSafe = sourceIsEvaluable(source);
    const values = new Map<VariableDeclaration, AbstractValue | undefined>();
    const callEvaluator = createCallEvaluator(source)();
    const module: PackageModule = {
        readConstant(identifier) {
            const declaration = declarationOf(identifier)?.asKind(SyntaxKind.VariableDeclaration);
            return declaration?.getSourceFile() === source
                ? module.bindingValue(declaration)
                : intrinsicUndefinedValue(identifier);
        },
        call: callEvaluator,
        bindingValue(declaration) {
            const binding = sourceIsSafe ? constantBinding(declaration) : undefined;
            if (binding === undefined || values.has(declaration)) {
                return values.get(declaration);
            }
            values.set(declaration, undefined);
            const context: EvaluationContext = createEvaluationContext(module.call, module.readConstant);
            const evaluatedValue = context.evaluate(binding.expression, context);
            const value = shareableConstantValue(declaration, binding.expression, evaluatedValue) ??
                opaqueResult('value');
            values.set(declaration, value);
            return value;
        }
    };
    return module;
}

export function createPackageModules(): (source: SourceFile) => PackageModule {
    const modules = new WeakMap<SourceFile, PackageModule>();
    return function (source) {
        const module = modules.get(source) ?? createPackageModule(source);
        modules.set(source, module);
        return module;
    };
}
