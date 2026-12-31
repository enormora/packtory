import type { ImportDeclaration } from 'ts-morph';
import type { CodeTargetMode } from '../liveness/runtime-code.ts';
import {
    isPackageLikeSpecifier,
    checkTargetExists,
    type ResolvedTarget,
    type ModuleCheck
} from './module-target-check.ts';
import { checkImportedExport } from './imported-name-check.ts';

function activeNamedImports(
    mode: CodeTargetMode,
    declaration: ImportDeclaration
): ReturnType<ImportDeclaration['getNamedImports']> {
    return mode === 'declaration'
        ? declaration.getNamedImports()
        : declaration.getNamedImports().filter(function (namedImport) {
            return !namedImport.isTypeOnly();
        });
}

function skipsImportTarget(context: ModuleCheck, declaration: ImportDeclaration, specifier: string): boolean {
    return isPackageLikeSpecifier(specifier) || context.mode === 'runtime' && declaration.isTypeOnly();
}

function checkDefaultImport(
    context: ModuleCheck,
    specifier: string,
    target: ResolvedTarget,
    declaration: ImportDeclaration
): void {
    if (declaration.getDefaultImport() !== undefined) {
        checkImportedExport(context, specifier, 'default', target);
    }
}

function checkNamedImports(
    context: ModuleCheck,
    specifier: string,
    target: ResolvedTarget,
    declaration: ImportDeclaration
): void {
    for (const namedImport of activeNamedImports(context.mode, declaration)) {
        checkImportedExport(context, specifier, namedImport.getName(), target);
    }
}

export function checkImportDeclaration(context: ModuleCheck, declaration: ImportDeclaration): void {
    const specifier = declaration.getModuleSpecifierValue();
    if (skipsImportTarget(context, declaration, specifier)) {
        return;
    }
    const target = checkTargetExists(context, specifier);
    if (target !== undefined && declaration.getNamespaceImport() === undefined) {
        checkDefaultImport(context, specifier, target, declaration);
        checkNamedImports(context, specifier, target, declaration);
    }
}
