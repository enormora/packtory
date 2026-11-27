import type { Expression, SourceFile } from 'ts-morph';
import type { PureImportTrust } from '../../configuration/dead-code-elimination-settings.ts';
import type { RuntimeModuleResolver } from '../runtime-module-resolution.ts';
import { registerEvaluationEnvironment, type EvaluationEnvironment } from './evaluation-environment.ts';
import { scanIntrinsicIntegrity } from './intrinsic-integrity.ts';
import { evaluateImportedConstant } from './imported-constant.ts';
import { createPackageEnvironment } from './package-environment.ts';

export function establishEvaluationEnvironment(
    sources: readonly SourceFile[],
    pureImports: readonly PureImportTrust[],
    resolveModule: RuntimeModuleResolver
): void {
    const environment: EvaluationEnvironment = {
        intrinsics: scanIntrinsicIntegrity(sources),
        pureImports,
        resolveRuntimeModule: resolveModule,
        readImportedConstant(expression: Expression) {
            return evaluateImportedConstant(expression, resolveModule);
        },
        ...createPackageEnvironment(sources, resolveModule)
    };
    for (const source of sources) {
        registerEvaluationEnvironment(source.getProject(), environment);
    }
}
