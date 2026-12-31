import { Node as TypeScriptMorphNode, type Expression } from 'ts-morph';
import type { RuntimeModuleResolver } from './package-resolution.ts';
import { createRuntimeSourceEvaluation } from './constant-evaluation.ts';
import { moduleDependenciesInitialize, moduleInitializesBinding } from './module-initialization.ts';
import type { EvaluatedValue } from './primitive-value.ts';
import { constantBinding, importedConstantExport } from './constant-export.ts';

export function evaluateImportedConstant(
    expression: Expression,
    resolveModule: RuntimeModuleResolver
): EvaluatedValue | undefined {
    const exported = importedConstantExport(expression, resolveModule);
    if (exported === undefined) {
        return undefined;
    }
    const binding = constantBinding(exported);
    if (binding === undefined || !moduleInitializesBinding(binding.declaration, resolveModule)) {
        return undefined;
    }
    if (
        expression.getFirstAncestor(TypeScriptMorphNode.isFunctionLikeDeclaration) !== undefined &&
        !moduleDependenciesInitialize(expression.getSourceFile(), resolveModule)
    ) {
        return undefined;
    }
    return createRuntimeSourceEvaluation(binding.expression.getSourceFile()).primitiveValue(binding.expression);
}
