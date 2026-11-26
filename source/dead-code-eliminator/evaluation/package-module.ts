import type { SourceFile, VariableDeclaration } from 'ts-morph';
import { opaqueResult, type AbstractValue } from './abstract-value.ts';
import { createCallEvaluator } from './callee-evaluation.ts';
import type { EvaluationContext } from './evaluation-context.ts';
import type { PackageModule } from './evaluation-environment.ts';
import { constantBinding } from './imported-constant.ts';
import { createEvaluationContext } from './local-call.ts';
import { sourceIsEvaluable } from './evaluable-source.ts';
import { shareableConstantValue } from './shareable-constant.ts';
import { createNamespaceValue, moduleBindingValue } from './package-binding.ts';

type PackageModules = (source: SourceFile) => PackageModule;

function createPackageModule(source: SourceFile, modules: PackageModules): PackageModule {
    const sourceIsSafe = sourceIsEvaluable(source);
    const values = new Map<VariableDeclaration, AbstractValue | undefined>();
    const callEvaluator = createCallEvaluator(source)();
    let namespace: AbstractValue | null = null;
    const module: PackageModule = {
        readConstant(identifier) {
            return moduleBindingValue(identifier, modules);
        },
        call: callEvaluator,
        bindingValue(declaration) {
            const binding = sourceIsSafe ? constantBinding(declaration) : undefined;
            if (binding === undefined || values.has(declaration)) {
                return values.get(declaration);
            }
            values.set(declaration, undefined);
            const context: EvaluationContext = {
                ...createEvaluationContext(module.call, module.readConstant),
                interpretPackages: true
            };
            const evaluatedValue = context.evaluate(binding.expression, context);
            const value = shareableConstantValue(declaration, binding.expression, evaluatedValue) ??
                opaqueResult('value');
            values.set(declaration, value);
            return value;
        },
        namespace() {
            namespace = namespace ?? createNamespaceValue(source, modules);
            return namespace;
        }
    };
    return module;
}

export function createPackageModules(): PackageModules {
    const modules = new WeakMap<SourceFile, PackageModule>();
    const moduleOf: PackageModules = function (source) {
        const module = modules.get(source) ?? createPackageModule(source, moduleOf);
        modules.set(source, module);
        return module;
    };
    return moduleOf;
}
