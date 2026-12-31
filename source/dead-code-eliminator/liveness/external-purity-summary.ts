import {
    Node as TypeScriptMorphNode,
    type ExportDeclaration,
    type ExportSpecifier,
    type FunctionDeclaration,
    type Project,
    type SourceFile,
    type Statement,
    type VariableDeclaration,
    type VariableStatement
} from 'ts-morph';
import type { RuntimeModuleResolver } from '../runtime-module-resolution.ts';
import type { ImportedExpressionOrigin } from '../evaluation/abstract-value.ts';
import { callResultPath } from '../imported-expression-origin.ts';
import {
    variableExportEntries,
    functionDeclarationEntries,
    localDeclarationEntries,
    type ExportPurity
} from './declaration-purity.ts';
import {
    isNamedExportPath,
    mergeModuleExportDeclaration,
    mergeNamespaceReexport,
    type RequestedExportPath,
    type ExportEntry,
    type ExternalPuritySummary,
    type ExportPurityRecorder,
    type ExternalPuritySummaryBuilder,
    type SummaryContext
} from './reexport-purity.ts';

function isProjectSummaryStore(value: unknown): value is Map<string, ExternalPuritySummary> {
    return value instanceof Map;
}

function projectSummaryCache(project: Project): Map<string, ExternalPuritySummary> {
    const stored: unknown = Reflect.get(project, projectSummaryCache.name);
    const cache = isProjectSummaryStore(stored) ? stored : new Map<string, ExternalPuritySummary>();
    Reflect.set(project, projectSummaryCache.name, cache);
    return cache;
}

function addVariableExport(declaration: VariableDeclaration, context: SummaryContext): void {
    for (const [ name, purity ] of variableExportEntries(declaration)) {
        context.exportPurities.set(name, purity);
    }
}

function importedNamespaceSources(sourceFile: SourceFile): ReadonlyMap<string, string> {
    const namespaces = new Map<string, string>();
    for (const declaration of sourceFile.getImportDeclarations()) {
        const namespace = declaration.getNamespaceImport();
        if (namespace !== undefined) {
            namespaces.set(namespace.getText(), declaration.getModuleSpecifierValue());
        }
    }
    return namespaces;
}

function mergeLocalNamedExport(context: SummaryContext, namedExport: ExportSpecifier): void {
    const exportedName = namedExport.getAliasNode()?.getText() ?? namedExport.getName();
    for (const declaration of namedExport.getLocalTargetDeclarations()) {
        for (const [ path, purity ] of localDeclarationEntries(declaration)) {
            context.exportPurities.set([ exportedName, ...path.slice(1) ], purity);
        }
    }
}

function mergeLocalExportDeclaration(context: SummaryContext, declaration: ExportDeclaration): void {
    for (const namedExport of declaration.getNamedExports()) {
        const namespaceSource = context.namespaces.get(namedExport.getName());
        if (namespaceSource === undefined) {
            mergeLocalNamedExport(context, namedExport);
        } else {
            mergeNamespaceReexport(context, namedExport, namespaceSource);
        }
    }
}

function mergeExportDeclaration(context: SummaryContext, declaration: ExportDeclaration): void {
    const moduleSpecifier = declaration.getModuleSpecifierValue();
    if (moduleSpecifier !== undefined) {
        mergeModuleExportDeclaration(context, declaration, moduleSpecifier);
        return;
    }
    mergeLocalExportDeclaration(context, declaration);
}

function addFunctionExport(statement: FunctionDeclaration, context: SummaryContext): void {
    if (!statement.hasExportKeyword() || statement.getName() !== context.requestedPath[0]) {
        return;
    }
    for (const [ path, purity ] of functionDeclarationEntries(statement)) {
        context.exportPurities.set(path, purity);
    }
}

function addVariableStatementExports(statement: VariableStatement, context: SummaryContext): void {
    if (!statement.hasExportKeyword()) {
        return;
    }
    for (const declaration of statement.getDeclarations()) {
        if (declaration.getName() === context.requestedPath[0]) {
            addVariableExport(declaration, context);
        }
    }
}

function mergeStatementExports(context: SummaryContext, statement: Statement): void {
    if (TypeScriptMorphNode.isFunctionDeclaration(statement)) {
        addFunctionExport(statement, context);
    } else if (TypeScriptMorphNode.isVariableStatement(statement)) {
        addVariableStatementExports(statement, context);
    } else if (TypeScriptMorphNode.isExportDeclaration(statement)) {
        mergeExportDeclaration(context, statement);
    }
}

function summaryContext(
    sourceFile: SourceFile,
    requestedPath: RequestedExportPath,
    exportPurities: ExportPurityRecorder,
    buildSummary: ExternalPuritySummaryBuilder
): SummaryContext {
    return {
        sourceFile,
        requestedPath,
        namespaces: importedNamespaceSources(sourceFile),
        exportPurities,
        buildSummary
    };
}

function inspectExports(
    sourceFile: SourceFile,
    requestedPath: RequestedExportPath,
    exportPurities: ExportPurityRecorder,
    buildSummary: ExternalPuritySummaryBuilder
): void {
    const context = summaryContext(sourceFile, requestedPath, exportPurities, buildSummary);
    for (const statement of sourceFile.getStatements()) {
        mergeStatementExports(context, statement);
    }
}

function buildExternalPuritySummary(sourceFile: SourceFile, requestedPath: RequestedExportPath): ExternalPuritySummary {
    const cache = projectSummaryCache(sourceFile.getProject());
    const cacheKey = JSON.stringify([ sourceFile.getFilePath(), requestedPath ]);
    const cached = cache.get(cacheKey);
    if (cached !== undefined) {
        return cached;
    }
    const exportPurities = new Map<string, ExportEntry>();
    const summary: ExternalPuritySummary = { exports: exportPurities };
    cache.set(cacheKey, summary);
    inspectExports(sourceFile, requestedPath, {
        set(path, purity) {
            exportPurities.set(JSON.stringify(path), { path, purity });
        }
    }, buildExternalPuritySummary);
    return summary;
}

function exportKey(origin: ImportedExpressionOrigin): string {
    return JSON.stringify(origin.path);
}

export function exportPurityForOrigin(
    origin: ImportedExpressionOrigin,
    containingSourceFile: SourceFile,
    resolveModule: RuntimeModuleResolver
): ExportPurity {
    const sourceFile = resolveModule(origin.from, containingSourceFile);
    if (sourceFile === undefined || !isNamedExportPath(origin.path)) {
        return 'unknown';
    }
    return buildExternalPuritySummary(sourceFile, origin.path).exports.get(exportKey(origin))?.purity ?? 'unknown';
}

export function exportHasPureObjectReturnForOrigin(
    origin: ImportedExpressionOrigin,
    containingSourceFile: SourceFile,
    resolveModule: RuntimeModuleResolver
): boolean {
    const sourceFile = resolveModule(origin.from, containingSourceFile);
    if (sourceFile === undefined || !isNamedExportPath(origin.path)) {
        return false;
    }
    const requestedPath = callResultPath(origin.path);
    return buildExternalPuritySummary(sourceFile, requestedPath).exports.get(JSON.stringify(requestedPath))?.purity ===
        'pure-object';
}
