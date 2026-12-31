import {
    Node as TypeScriptMorphNode,
    type ExportDeclaration,
    type ExportSpecifier,
    type FunctionDeclaration,
    type SourceFile,
    type Statement,
    type VariableDeclaration,
    type VariableStatement
} from 'ts-morph';
import { variableExportEntries, functionDeclarationEntries, localDeclarationEntries } from './declaration-purity.ts';
import {
    mergeModuleExportDeclaration,
    mergeNamespaceReexport,
    type RequestedExportPath,
    type ExportPurityRecorder,
    type ExternalPuritySummaryBuilder,
    type SummaryContext
} from './reexport-purity.ts';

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

export function inspectExports(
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
