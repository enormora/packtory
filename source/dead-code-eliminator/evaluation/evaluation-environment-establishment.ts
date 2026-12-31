import type { Expression, SourceFile } from 'ts-morph';
import { registerModuleResolver, type RuntimeModuleResolver } from './package-resolution.ts';
import { registerEvaluationEnvironment, type EvaluationEnvironment } from './evaluation-environment.ts';
import { scanIntrinsicIntegrity } from './intrinsic-integrity.ts';
import { evaluateImportedConstant } from './imported-constant.ts';
import { createPackageEnvironment } from './package-environment.ts';

export function establishEvaluationEnvironment(
    sources: readonly SourceFile[],
    resolveModule: RuntimeModuleResolver
): void {
    for (const source of sources) {
        registerModuleResolver(source.getProject(), resolveModule);
    }
    const environment: EvaluationEnvironment = {
        intrinsics: scanIntrinsicIntegrity(sources),
        readImportedConstant(expression: Expression) {
            return evaluateImportedConstant(expression, resolveModule);
        },
        ...createPackageEnvironment(sources, resolveModule)
    };
    for (const source of sources) {
        registerEvaluationEnvironment(source.getProject(), environment);
    }
}
