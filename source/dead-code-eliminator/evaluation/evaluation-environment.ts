import { constant } from 'remeda';
import type { Expression, Project, SourceFile, VariableDeclaration } from 'ts-morph';
import type { PureImportTrust } from '../../configuration/dead-code-elimination-settings.ts';
import { resolveRuntimeModule, type RuntimeModuleResolver } from '../runtime-module-resolution.ts';
import type { GlobalPath } from './global-path.ts';
import type { EvaluatedValue } from './primitive-value.ts';
import { opaqueResult, type AbstractValue } from './abstract-value.ts';
import type { EvaluationContext } from './evaluation-context.ts';

export type PackageModule = Pick<EvaluationContext, 'call' | 'readConstant'> & {
    readonly bindingValue: (declaration: VariableDeclaration) => AbstractValue | undefined;
    readonly namespace: () => AbstractValue;
};

export type IntrinsicIntegrity = {
    readonly isIntact: (path: GlobalPath) => boolean;
};

export type EvaluationEnvironment = {
    readonly intrinsics: IntrinsicIntegrity;
    readonly pureImports: readonly PureImportTrust[];
    readonly resolveRuntimeModule: RuntimeModuleResolver;
    readonly readImportedConstant: (expression: Expression) => EvaluatedValue | undefined;
    readonly packageModule: (source: SourceFile) => PackageModule;
};

function unregisteredEnvironment(): EvaluationEnvironment {
    return {
        intrinsics: {
            isIntact() {
                return false;
            }
        },
        pureImports: [],
        resolveRuntimeModule,
        readImportedConstant: constant(undefined),
        packageModule() {
            return {
                readConstant: constant(undefined),
                call: constant(undefined),
                bindingValue: constant(undefined),
                namespace: constant(opaqueResult('value'))
            };
        }
    };
}

const environmentByProject = new WeakMap<Project, EvaluationEnvironment>();

export function registerEvaluationEnvironment(project: Project, environment: EvaluationEnvironment): void {
    environmentByProject.set(project, environment);
}

export function evaluationEnvironmentOf(source: SourceFile): EvaluationEnvironment {
    return environmentByProject.get(source.getProject()) ?? unregisteredEnvironment();
}

export function intrinsicIntegrityOf(source: SourceFile): IntrinsicIntegrity {
    return evaluationEnvironmentOf(source).intrinsics;
}
