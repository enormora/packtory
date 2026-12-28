import {
    Node as TypeScriptMorphNode,
    type ExportDeclaration,
    type ExportSpecifier,
    type Expression,
    type FunctionDeclaration,
    type MethodDeclaration,
    type ObjectLiteralExpression,
    type Project,
    type PropertyAssignment,
    type SourceFile,
    type Statement,
    type VariableDeclaration,
    type VariableStatement
} from 'ts-morph';
import { constant } from 'remeda';
import { resolveRuntimeModule, type RuntimeModuleResolver } from '../runtime-module-resolution.ts';
import { bindingShapeIsStable, bindingValueIsStable } from '../binding-stability.ts';
import type { ImportedExpressionOrigin } from '../evaluation/abstract-value.ts';
import { callResultPath } from '../imported-expression-origin.ts';
import { unwrapExpression } from '../expression-unwrapping.ts';
import {
    builderCallIsPure,
    builderIsSynchronous,
    builderReturnExpression,
    objectDataShapeIsKnown,
    objectMemberName,
    type BuilderFunction
} from './builder-return.ts';

export type ExportPurity = 'module-namespace' | 'pure-callable' | 'pure-object' | 'unknown';

type ExportPath = ImportedExpressionOrigin['path'];
type RequestedExportPath = readonly [string, ...ExportPath];
type ExportEntry = { readonly path: ExportPath; readonly purity: ExportPurity; };
type ExternalPuritySummary = { readonly exports: ReadonlyMap<string, ExportEntry>; };

type ExportPurityEntry = readonly [ExportPath, ExportPurity];

type ExportPurityRecorder = {
    readonly set: (key: ExportPath, value: ExportPurity) => unknown;
};

type ExternalPuritySummaryBuilder = (
    sourceFile: SourceFile,
    requestedPath: RequestedExportPath
) => ExternalPuritySummary;
type ObjectEntriesCollector = (
    exportName: ExportPath,
    initializer: ObjectLiteralExpression
) => Iterable<ExportPurityEntry>;

type SummaryContext = {
    readonly sourceFile: SourceFile;
    readonly requestedPath: RequestedExportPath;
    readonly namespaces: ReadonlyMap<string, string>;
    readonly exportPurities: ExportPurityRecorder;
    readonly buildSummary: ExternalPuritySummaryBuilder;
};

type SupportedObjectProperty = MethodDeclaration | PropertyAssignment;

type ReexportNames = { readonly source: string; readonly exported: string; };

function isNamedExportPath(path: ExportPath): path is RequestedExportPath {
    return typeof path[0] === 'string';
}

function isProjectSummaryStore(value: unknown): value is Map<string, ExternalPuritySummary> {
    return value instanceof Map;
}

function projectSummaryCache(project: Project): Map<string, ExternalPuritySummary> {
    const stored: unknown = Reflect.get(project, projectSummaryCache.name);
    const cache = isProjectSummaryStore(stored) ? stored : new Map<string, ExternalPuritySummary>();
    Reflect.set(project, projectSummaryCache.name, cache);
    return cache;
}

function callablePurity(builder: BuilderFunction): ExportPurity {
    return builderCallIsPure(builder) ? 'pure-callable' : 'unknown';
}

function propertyInitializerPurity(initializer: Expression): ExportPurity {
    if (TypeScriptMorphNode.isFunctionExpression(initializer) || TypeScriptMorphNode.isArrowFunction(initializer)) {
        return callablePurity(initializer);
    }
    return TypeScriptMorphNode.isObjectLiteralExpression(initializer) && objectDataShapeIsKnown(initializer)
        ? 'pure-object'
        : 'unknown';
}

function supportedObjectProperty(property: TypeScriptMorphNode): SupportedObjectProperty | undefined {
    if (TypeScriptMorphNode.isMethodDeclaration(property) || TypeScriptMorphNode.isPropertyAssignment(property)) {
        return property;
    }
    return undefined;
}

function propertyPurity(property: SupportedObjectProperty): ExportPurity {
    if (TypeScriptMorphNode.isMethodDeclaration(property)) {
        return callablePurity(property);
    }
    return propertyInitializerPurity(property.getInitializerOrThrow());
}

function* builderReturnObjectEntries(
    exportName: ExportPath,
    builder: BuilderFunction,
    collectObjectEntries: ObjectEntriesCollector
): Iterable<ExportPurityEntry> {
    if (!builderIsSynchronous(builder)) {
        return;
    }
    const unwrapped = unwrapExpression(builderReturnExpression(builder));
    if (TypeScriptMorphNode.isObjectLiteralExpression(unwrapped) && objectDataShapeIsKnown(unwrapped)) {
        yield* collectObjectEntries(callResultPath(exportName), unwrapped);
    }
}

function* methodReturnObjectEntries(
    propertyPath: ExportPath,
    property: TypeScriptMorphNode,
    collectObjectEntries: ObjectEntriesCollector
): Iterable<ExportPurityEntry> {
    if (TypeScriptMorphNode.isMethodDeclaration(property)) {
        yield* builderReturnObjectEntries(propertyPath, property, collectObjectEntries);
    }
}

function* propertyAssignmentReturnObjectEntries(
    propertyPath: ExportPath,
    property: TypeScriptMorphNode,
    collectObjectEntries: ObjectEntriesCollector
): Iterable<ExportPurityEntry> {
    if (!TypeScriptMorphNode.isPropertyAssignment(property)) {
        return;
    }
    const initializer = property.getInitializerOrThrow();
    if (TypeScriptMorphNode.isFunctionExpression(initializer) || TypeScriptMorphNode.isArrowFunction(initializer)) {
        yield* builderReturnObjectEntries(propertyPath, initializer, collectObjectEntries);
    }
}

function* objectPropertyExportEntries(
    exportName: ExportPath,
    property: TypeScriptMorphNode,
    collectObjectEntries: ObjectEntriesCollector
): Iterable<ExportPurityEntry> {
    const supportedProperty = supportedObjectProperty(property);
    if (supportedProperty === undefined) {
        return;
    }
    const name = objectMemberName(supportedProperty);
    const propertyPath: ExportPath = [ ...exportName, name ];
    yield [ propertyPath, propertyPurity(supportedProperty) ];
    yield* methodReturnObjectEntries(propertyPath, supportedProperty, collectObjectEntries);
    yield* propertyAssignmentReturnObjectEntries(propertyPath, supportedProperty, collectObjectEntries);
}

function* objectLiteralExportEntries(
    exportName: ExportPath,
    initializer: ObjectLiteralExpression
): Iterable<ExportPurityEntry> {
    if (!objectDataShapeIsKnown(initializer)) {
        return;
    }
    for (const property of initializer.getProperties()) {
        yield* objectPropertyExportEntries(exportName, property, objectLiteralExportEntries);
    }
    yield [ exportName, 'pure-object' ];
}

function variableExportIsStable(declaration: VariableDeclaration): boolean {
    const identifier = declaration.getNameNode();
    if (!TypeScriptMorphNode.isIdentifier(identifier) || !bindingValueIsStable(identifier)) {
        return false;
    }
    return !TypeScriptMorphNode.isObjectLiteralExpression(declaration.getInitializer()) ||
        bindingShapeIsStable(identifier, constant(false));
}

function* callableExportEntries(name: string, builder: BuilderFunction): Iterable<ExportPurityEntry> {
    const path = [ name ];
    yield [ path, callablePurity(builder) ];
    yield* builderReturnObjectEntries(path, builder, objectLiteralExportEntries);
}

function* variableExportEntries(declaration: VariableDeclaration): Iterable<ExportPurityEntry> {
    if (!variableExportIsStable(declaration)) {
        return;
    }
    const initializer = declaration.getInitializer();
    const name = declaration.getName();
    if (TypeScriptMorphNode.isObjectLiteralExpression(initializer)) {
        yield* objectLiteralExportEntries([ name ], initializer);
    }
    if (TypeScriptMorphNode.isFunctionExpression(initializer) || TypeScriptMorphNode.isArrowFunction(initializer)) {
        yield* callableExportEntries(name, initializer);
    }
}

function addVariableExport(declaration: VariableDeclaration, context: SummaryContext): void {
    for (const [ name, purity ] of variableExportEntries(declaration)) {
        context.exportPurities.set(name, purity);
    }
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
    const target = resolveRuntimeModule(moduleSpecifier, context.sourceFile);
    return target === undefined ? undefined : context.buildSummary(target, requestedPath);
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
    const target = resolveRuntimeModule(moduleSpecifier, context.sourceFile);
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

function mergeModuleExportDeclaration(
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

function mergeNamespaceReexport(
    context: SummaryContext,
    namedExport: ExportSpecifier,
    namespaceSource: string
): void {
    const sourceName = namedExport.getName();
    const exportedName = namedExport.getAliasNode()?.getText() ?? sourceName;
    mergeNamespaceExports(context, exportedName, namespaceSource);
}

function* functionDeclarationEntries(declaration: FunctionDeclaration): Iterable<ExportPurityEntry> {
    const name = declaration.getNameNodeOrThrow();
    if (bindingValueIsStable(name)) {
        yield* callableExportEntries(name.getText(), declaration);
    }
}

function* localDeclarationEntries(declaration: TypeScriptMorphNode): Iterable<ExportPurityEntry> {
    if (TypeScriptMorphNode.isFunctionDeclaration(declaration)) {
        yield* functionDeclarationEntries(declaration);
    }
    if (TypeScriptMorphNode.isVariableDeclaration(declaration)) {
        yield* variableExportEntries(declaration);
    }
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
