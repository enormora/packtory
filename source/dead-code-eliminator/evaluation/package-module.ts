import { Node as TypeScriptMorphNode, type SourceFile } from 'ts-morph';
import { computeOnce } from '../../common/compute-once.ts';
import { isRecordResult, opaqueResult, type AbstractValue } from './abstract-value.ts';
import { createCallEvaluator } from './callee-evaluation.ts';
import type { PackageModule } from './evaluation-environment.ts';
import type { PackageState } from './package-initialization.ts';
import { declarationIsStable, type PackageExportDeclaration } from './package-export.ts';
import { shareableConstantValue } from './shareable-constant.ts';
import { createNamespaceValue } from './package-binding.ts';
import { intrinsicUndefinedValue } from './global-reference.ts';

type PackageModules = (source: SourceFile) => PackageModule;

function sharedValue(
    declaration: PackageExportDeclaration,
    value: AbstractValue,
    rootOf: PackageState['rootOf']
): AbstractValue | undefined {
    if (
        !TypeScriptMorphNode.isVariableDeclaration(declaration) ||
        isRecordResult(value) && rootOf(value.value.allocation) !== undefined
    ) {
        return value;
    }
    return shareableConstantValue(declaration, declaration.getInitializerOrThrow(), value);
}

function createPackageModule(source: SourceFile, modules: PackageModules, state: PackageState): PackageModule {
    const callEvaluator = createCallEvaluator(source)();
    let namespace: AbstractValue | null = null;
    return {
        readConstant: intrinsicUndefinedValue,
        call: callEvaluator,
        bindingValue(declaration) {
            if (!declarationIsStable(declaration)) {
                return undefined;
            }
            const cell = state.scopeOf(source, modules).get(declaration);
            return cell === undefined ? opaqueResult('value') : sharedValue(declaration, cell.value, state.rootOf);
        },
        namespace() {
            namespace = namespace ?? createNamespaceValue(source, modules);
            return namespace;
        }
    };
}

export type PackageModuleState = Pick<PackageState, 'globalObject' | 'rootOf'> & {
    readonly moduleOf: PackageModules;
};

export function createPackageModules(state: PackageState): PackageModuleState {
    const modules = new WeakMap<SourceFile, PackageModule>();
    const moduleOf: PackageModules = function (source) {
        return computeOnce(modules, source, function () {
            return createPackageModule(source, moduleOf, state);
        });
    };
    return { moduleOf, rootOf: state.rootOf, globalObject: state.globalObject };
}
