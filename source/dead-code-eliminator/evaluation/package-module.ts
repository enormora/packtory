import { Node as TypeScriptMorphNode, type SourceFile } from 'ts-morph';
import { bindingValueIsStable } from '../binding-stability.ts';
import { isRecordResult, opaqueResult, type AbstractValue } from './abstract-value.ts';
import { createCallEvaluator } from './callee-evaluation.ts';
import type { PackageModule } from './evaluation-environment.ts';
import type { PackageState } from './package-initialization.ts';
import { shareableConstantValue } from './shareable-constant.ts';
import { createNamespaceValue } from './package-binding.ts';
import { intrinsicUndefinedValue } from './global-reference.ts';
import type { PackageExportDeclaration } from './package-declaration.ts';

type PackageModules = (source: SourceFile) => PackageModule;

const stableDeclarations = new WeakMap<PackageExportDeclaration, { readonly stable: boolean; }>();

function declarationIsStable(declaration: PackageExportDeclaration): boolean {
    const name = declaration.getNameNode();
    const known = stableDeclarations.get(declaration) ?? {
        stable: TypeScriptMorphNode.isIdentifier(name) && bindingValueIsStable(name)
    };
    stableDeclarations.set(declaration, known);
    return known.stable;
}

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
        const module = modules.get(source) ?? createPackageModule(source, moduleOf, state);
        modules.set(source, module);
        return module;
    };
    return { moduleOf, rootOf: state.rootOf, globalObject: state.globalObject };
}
