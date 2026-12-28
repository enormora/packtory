import { ts } from 'ts-morph';
import { preparationPasses, type SourcePreparation } from '../../source-transformation/source-preparation.ts';
import type { PreparedModule } from '../exports/prepared-module-graph.ts';
import type { RuntimeModuleResolver } from '../runtime-module-resolution.ts';
import type { ExpressionPurityChecker } from '../imported-expression-origin.ts';
import { createBundleConstantEvaluator } from '../evaluation/bundle-constant-evaluation.ts';
import { createModuleConstantSnapshot } from '../evaluation/module-constant-snapshot.ts';
import { resolveModuleOnce } from '../evaluation/package-resolution.ts';
import { prepareResolvedRuntimeSource } from './runtime-source-preparation.ts';

export function prepareBundleSources(
    preparations: readonly SourcePreparation[],
    modules: readonly PreparedModule[],
    resolveModule: RuntimeModuleResolver,
    isPure: ExpressionPurityChecker
): void {
    const resolveImport = resolveModuleOnce.bind(undefined, resolveModule);
    const passes = preparationPasses(preparations, function () {
        return JSON.stringify(modules.map(function (file) {
            return file.sourceFile.getFullText();
        }));
    });
    for (const pass of passes) {
        const importers = new Set(pass.filter(function ({ sourceFile }) {
            return sourceFile.compilerNode.statements.find(ts.isImportDeclaration) !== undefined;
        }));
        const evaluateImport = importers.size > 0
            ? createBundleConstantEvaluator(createModuleConstantSnapshot(modules, resolveImport), resolveImport)
            : undefined;
        for (const preparation of pass) {
            prepareResolvedRuntimeSource(preparation, importers.has(preparation) ? evaluateImport : undefined, isPure);
        }
    }
}
