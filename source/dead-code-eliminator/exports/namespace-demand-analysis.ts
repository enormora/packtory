import type { Node as TypeScriptMorphNode, SourceFile } from 'ts-morph';
import { createRuntimeSourceEvaluation, createSourceEvaluations } from '../evaluation/constant-evaluation.ts';
import { bindingReferenceTargets, createBindingReferenceResolver } from '../binding-references.ts';
import type { NamespaceDeclaration } from './namespace-declaration.ts';
import type { ExportTargetResolver } from './module-export-resolver.ts';
import { createExportedNamespaceDemand, type ExportedNamespace } from './exported-namespace-demand.ts';
import { namespaceBindingDemand, type NamespaceBindingContext } from './namespace-binding-demand.ts';
import { namespaceExpressionDemand, type NamespaceExpressionContext } from './namespace-expression-demand.ts';
import {
    createNamespaceDemandSolver,
    namespaceDemandLimits,
    namespaceSyntaxBudgetSize
} from './namespace-demand-solver.ts';
import { namespaceProperties } from './namespace-demand.ts';

export type NamespaceDemandPolicy = Pick<NamespaceExpressionContext, 'receiverDemand'> & {
    readonly isObserved: NamespaceBindingContext['isObserved'];
};
export type NamespaceDemandAnalysis = {
    readonly properties: (declaration: NamespaceDeclaration) => ReadonlySet<string> | undefined;
    readonly exportProperties: (source: SourceFile, name: string) => ReadonlySet<string> | undefined;
};

export function createNamespaceDemandAnalysis(
    files: readonly SourceFile[],
    publicFiles: ReadonlySet<SourceFile>,
    resolveModule: ExportTargetResolver,
    policy: NamespaceDemandPolicy
): NamespaceDemandAnalysis {
    const solver = createNamespaceDemandSolver<ExportedNamespace | TypeScriptMorphNode>(
        namespaceDemandLimits([ namespaceSyntaxBudgetSize(files) ])
    );
    const analyzedFiles = new Set(files);
    const exportedDemand = createExportedNamespaceDemand(analyzedFiles, publicFiles, resolveModule);
    const exportedKeys = new Map<SourceFile, Map<string, ExportedNamespace>>();
    const references = createBindingReferenceResolver(bindingReferenceTargets);
    const evaluations = createSourceEvaluations(createRuntimeSourceEvaluation);

    function exportKey(source: SourceFile, name: string): ExportedNamespace {
        const keys = exportedKeys.get(source) ?? new Map<string, ExportedNamespace>();
        exportedKeys.set(source, keys);
        const key = keys.get(name) ?? { source, name };
        keys.set(name, key);
        return key;
    }

    const context: NamespaceBindingContext & NamespaceExpressionContext = {
        ...policy,
        analyzedFiles,
        binding(declaration) {
            return solver.read(declaration, function () {
                return namespaceBindingDemand(declaration, context);
            });
        },
        expression(expression) {
            return solver.read(expression, function () {
                return namespaceExpressionDemand(expression, context);
            });
        },
        exported(source, name) {
            const key = exportKey(source, name);
            return solver.read(key, function () {
                return exportedDemand(key, context);
            });
        },
        primitive(expression) {
            return evaluations(expression.getSourceFile()).primitiveValue(expression);
        },
        references
    };

    return {
        properties(declaration) {
            return namespaceProperties(solver.resolve(declaration, function () {
                return namespaceBindingDemand(declaration, context);
            }));
        },
        exportProperties(source, name) {
            const key = exportKey(source, name);
            return namespaceProperties(solver.resolve(key, function () {
                return exportedDemand(key, context);
            }));
        }
    };
}
