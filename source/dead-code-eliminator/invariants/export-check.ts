import type { ExportDeclaration, SourceFile } from 'ts-morph';
import type { CodeTargetMode } from '../liveness/runtime-code.ts';
import {
    isPackageLikeSpecifier,
    checkTargetExists,
    type ResolvedTarget,
    type ModuleCheck
} from './module-target-check.ts';
import { checkImportedExport } from './imported-name-check.ts';

type ResolvedExportTarget = {
    readonly specifier: string;
    readonly target: ResolvedTarget;
};

const localDeclarationMethods = [
    'getClass',
    'getEnum',
    'getFunction',
    'getInterface',
    'getModule',
    'getTypeAlias',
    'getVariableDeclaration'
] as const;

function isNamedExportActive(mode: CodeTargetMode, exportDeclaration: ExportDeclaration): boolean {
    return mode === 'declaration' || !exportDeclaration.isTypeOnly();
}

function exportTarget(context: ModuleCheck, declaration: ExportDeclaration): ResolvedExportTarget | undefined {
    const specifier = declaration.getModuleSpecifierValue();
    if (
        specifier === undefined ||
        !isNamedExportActive(context.mode, declaration) ||
        isPackageLikeSpecifier(specifier)
    ) {
        return undefined;
    }
    const target = checkTargetExists(context, specifier);
    return target === undefined ? undefined : { specifier, target };
}

function checkReExportNames(
    context: ModuleCheck,
    declaration: ExportDeclaration,
    specifier: string,
    target: ResolvedTarget
): void {
    for (const namedExport of declaration.getNamedExports()) {
        checkImportedExport(context, specifier, namedExport.getName(), target);
    }
}

function hasLocalImportBinding(sourceFile: SourceFile, name: string): boolean {
    const names = sourceFile.getImportDeclarations().flatMap(function (declaration) {
        return [
            declaration.getDefaultImport()?.getText(),
            declaration.getNamespaceImport()?.getText(),
            ...declaration.getNamedImports().map(function (namedImport) {
                return namedImport.getAliasNode()?.getText() ?? namedImport.getName();
            })
        ];
    });
    return names.includes(name);
}

function hasLocalBinding(sourceFile: SourceFile, name: string): boolean {
    return localDeclarationMethods.some(function (method) {
        return sourceFile[method](name) !== undefined;
    }) || hasLocalImportBinding(sourceFile, name);
}

function checkLocalExportNames(context: ModuleCheck, declaration: ExportDeclaration): void {
    if (declaration.getModuleSpecifierValue() !== undefined || !isNamedExportActive(context.mode, declaration)) {
        return;
    }
    for (const namedExport of declaration.getNamedExports()) {
        const localName = namedExport.getName();
        if (!hasLocalBinding(declaration.getSourceFile(), localName)) {
            context.issues.add([
                `${context.index.bundle.name}: ${context.importerTargetPath}`,
                `exports local ${localName}, but no local binding remains`
            ]
                .join(' '));
        }
    }
}

export function checkExportDeclaration(context: ModuleCheck, declaration: ExportDeclaration): void {
    checkLocalExportNames(context, declaration);
    const resolved = exportTarget(context, declaration);
    if (resolved !== undefined) {
        checkReExportNames(context, declaration, resolved.specifier, resolved.target);
    }
}
