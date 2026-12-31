import type { ExportDeclaration, ExportSpecifier, SourceFile } from 'ts-morph';
import { resolvePackageModule } from '../evaluation/package-resolution.ts';
import type { ExportPurity, ExportPath } from './object-export-purity.ts';

export type RequestedExportPath = readonly [string, ...ExportPath];

export type ExportEntry = { readonly path: ExportPath; readonly purity: ExportPurity; };

export type ExternalPuritySummary = { readonly exports: ReadonlyMap<string, ExportEntry>; };

export type ExportPurityRecorder = {
    readonly set: (key: ExportPath, value: ExportPurity) => unknown;
};

export type ExternalPuritySummaryBuilder = (
    sourceFile: SourceFile,
    requestedPath: RequestedExportPath
) => ExternalPuritySummary;

export type SummaryContext = {
    readonly sourceFile: SourceFile;
    readonly requestedPath: RequestedExportPath;
    readonly namespaces: ReadonlyMap<string, string>;
    readonly exportPurities: ExportPurityRecorder;
    readonly buildSummary: ExternalPuritySummaryBuilder;
};

type ReexportNames = { readonly source: string; readonly exported: string; };

export function isNamedExportPath(path: ExportPath): path is RequestedExportPath {
    return typeof path[0] === 'string';
}

function mergeStarExports(context: SummaryContext, source: ReadonlyMap<string, ExportEntry>): void {
    for (const entry of source.values()) {
        context.exportPurities.set(entry.path, entry.purity);
    }
}

function resolvedModuleSummary(
    context: SummaryContext,
    moduleSpecifier: string,
    requestedPath: RequestedExportPath
): ExternalPuritySummary | undefined {
    const target = resolvePackageModule(moduleSpecifier, context.sourceFile);
    return target === undefined ? undefined : context.buildSummary(target, requestedPath);
}

function mergeNestedNamedExport(
    context: SummaryContext,
    names: ReexportNames,
    summary: ExternalPuritySummary
): void {
    for (const entry of summary.exports.values()) {
        if (entry.path[0] === names.source) {
            context.exportPurities.set([ names.exported, ...entry.path.slice(1) ], entry.purity);
        }
    }
}

function mergeNamedExport(
    context: SummaryContext,
    namedExport: ExportSpecifier,
    moduleSpecifier: string
): void {
    const sourceName = namedExport.getName();
    const exportedName = namedExport.getAliasNode()?.getText() ?? sourceName;
    if (exportedName === context.requestedPath[0]) {
        const summary = resolvedModuleSummary(context, moduleSpecifier, [
            sourceName,
            ...context.requestedPath.slice(1)
        ]);
        if (summary !== undefined) {
            mergeNestedNamedExport(context, { source: sourceName, exported: exportedName }, summary);
        }
    }
}

function mergeNamedExports(
    context: SummaryContext,
    declaration: ExportDeclaration,
    moduleSpecifier: string
): void {
    for (const namedExport of declaration.getNamedExports()) {
        mergeNamedExport(context, namedExport, moduleSpecifier);
    }
}

function mergeModuleExportsByKind(
    context: SummaryContext,
    declaration: ExportDeclaration,
    moduleSpecifier: string
): void {
    if (declaration.getNamedExports().length === 0) {
        const summary = resolvedModuleSummary(context, moduleSpecifier, context.requestedPath);
        if (summary !== undefined) {
            mergeStarExports(context, summary.exports);
        }
        return;
    }
    mergeNamedExports(context, declaration, moduleSpecifier);
}

function mergeNamespaceExports(context: SummaryContext, exportedName: string, moduleSpecifier: string): void {
    if (exportedName !== context.requestedPath[0]) {
        return;
    }
    const target = resolvePackageModule(moduleSpecifier, context.sourceFile);
    if (target === undefined) {
        return;
    }
    const nestedPath = context.requestedPath.slice(1);
    if (isNamedExportPath(nestedPath)) {
        for (const entry of context.buildSummary(target, nestedPath).exports.values()) {
            context.exportPurities.set([ exportedName, ...entry.path ], entry.purity);
        }
    } else {
        context.exportPurities.set([ exportedName ], 'module-namespace');
    }
}

export function mergeModuleExportDeclaration(
    context: SummaryContext,
    declaration: ExportDeclaration,
    moduleSpecifier: string
): void {
    const namespaceExport = declaration.getNamespaceExport();
    if (namespaceExport !== undefined) {
        mergeNamespaceExports(context, namespaceExport.getName(), moduleSpecifier);
        return;
    }
    mergeModuleExportsByKind(context, declaration, moduleSpecifier);
}

export function mergeNamespaceReexport(
    context: SummaryContext,
    namedExport: ExportSpecifier,
    namespaceSource: string
): void {
    const sourceName = namedExport.getName();
    const exportedName = namedExport.getAliasNode()?.getText() ?? sourceName;
    mergeNamespaceExports(context, exportedName, namespaceSource);
}
