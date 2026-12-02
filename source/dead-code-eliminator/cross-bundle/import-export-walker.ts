import { Node as TypeScriptMorphNode, type ExportDeclaration, type ImportDeclaration, type SourceFile } from 'ts-morph';
import type { SourceLineResolver } from '../../source-transformation/source-preparation.ts';
import type { LinkedCodeArtifactModuleReference } from '../../dependency-scanner/artifact-module-reference.ts';
import { bindingIdentifier } from '../reachability/binding-identifier.ts';
import { emitRetentionSeed, type CrossBundleSeedReason, type DeadCodeEliminationTrace } from '../trace.ts';
import type { IndexedBundle, ResolvedTarget } from './bundle-index.ts';
import type { CrossBundleSeedStore } from './seed-store.ts';

export type WalkContext = {
    readonly originalLineFor: SourceLineResolver;
    readonly indexed: ReadonlyMap<string, IndexedBundle>;
    readonly registerSeed: CrossBundleSeedStore['register'];
    readonly sourceBundleName: string;
    readonly inputFilePath: string;
    readonly sourceTargetFilePath: string;
    readonly linkedReferences: ReadonlyMap<string, LinkedCodeArtifactModuleReference>;
    readonly localReachable: ReadonlySet<string>;
    readonly trace: DeadCodeEliminationTrace;
};

type SeedStatement = ExportDeclaration | ImportDeclaration;

type CrossBundleSeedInput = {
    readonly context: WalkContext;
    readonly target: ResolvedTarget;
    readonly seed: string;
    readonly statement: SeedStatement;
    readonly reason: CrossBundleSeedReason;
};

type TargetBindingSeedInput = {
    readonly context: WalkContext;
    readonly target: ResolvedTarget;
    readonly name: string;
    readonly statement: SeedStatement;
    readonly reason: CrossBundleSeedReason;
};

function localNameOfNamedImport(namedImport: ReturnType<ImportDeclaration['getNamedImports']>[number]): string {
    const aliasNode = namedImport.getAliasNode();
    return aliasNode === undefined ? namedImport.getName() : aliasNode.getText();
}

function isLocalBindingReachable(context: WalkContext, localName: string): boolean {
    return context.localReachable.has(bindingIdentifier(context.sourceTargetFilePath, localName));
}

function recordCrossBundleSeed(input: CrossBundleSeedInput): void {
    const { context, reason, seed, statement, target } = input;
    if (context.registerSeed(target.bundleName, seed) && context.trace !== undefined) {
        emitRetentionSeed(context.trace, {
            type: 'cross-bundle-seed-added',
            bundleName: target.bundleName,
            bindingIdentifier: seed,
            sourceBundleName: context.sourceBundleName,
            inputFilePath: context.inputFilePath,
            line: context.originalLineFor(statement),
            moduleSpecifier: target.moduleSpecifier,
            reason
        });
    }
}

function seedTargetBinding(input: TargetBindingSeedInput): void {
    const { context, name, reason, statement, target } = input;
    recordCrossBundleSeed({
        context,
        target,
        seed: bindingIdentifier(target.targetFilePath, name),
        statement,
        reason
    });
}

function seedAllTargetBindings(
    context: WalkContext,
    target: ResolvedTarget,
    statement: SeedStatement,
    reason: CrossBundleSeedReason
): void {
    for (const binding of target.fileBindings.bindings) {
        seedTargetBinding({
            context,
            target,
            name: binding.name,
            statement,
            reason
        });
    }
}

function recordDefaultImportSeed(
    importDeclaration: ImportDeclaration,
    target: ResolvedTarget,
    context: WalkContext
): void {
    const defaultImport = importDeclaration.getDefaultImport();
    if (defaultImport === undefined || !isLocalBindingReachable(context, defaultImport.getText())) {
        return;
    }
    seedTargetBinding({
        context,
        target,
        name: 'default',
        statement: importDeclaration,
        reason: 'default-import'
    });
}

function recordNamedImportSeeds(
    importDeclaration: ImportDeclaration,
    target: ResolvedTarget,
    context: WalkContext
): void {
    for (const namedImport of importDeclaration.getNamedImports()) {
        if (isLocalBindingReachable(context, localNameOfNamedImport(namedImport))) {
            seedTargetBinding({
                context,
                target,
                name: namedImport.getName(),
                statement: importDeclaration,
                reason: 'named-import'
            });
        }
    }
}

function crossBundleTarget(statement: SeedStatement, context: WalkContext): ResolvedTarget | undefined {
    const specifier = statement.getModuleSpecifierValue();
    const reference = specifier === undefined ? undefined : context.linkedReferences.get(specifier);
    if (reference === undefined) {
        return undefined;
    }
    const fileBindings = context.indexed.get(reference.packageName)?.bindingsByFilePath.get(reference.targetFilePath);
    if (fileBindings === undefined) {
        return undefined;
    }
    return {
        bundleName: reference.packageName,
        targetFilePath: reference.targetFilePath,
        fileBindings,
        moduleSpecifier: reference.emittedSpecifier
    };
}

function processImportDeclaration(importDeclaration: ImportDeclaration, context: WalkContext): void {
    const target = crossBundleTarget(importDeclaration, context);
    if (target === undefined) {
        return;
    }
    const namespaceImport = importDeclaration.getNamespaceImport();
    if (namespaceImport !== undefined) {
        if (isLocalBindingReachable(context, namespaceImport.getText())) {
            seedAllTargetBindings(context, target, importDeclaration, 'namespace-import');
        }
        return;
    }
    recordDefaultImportSeed(importDeclaration, target, context);
    recordNamedImportSeeds(importDeclaration, target, context);
}

function recordNamedReExportSeeds(
    exportDeclaration: ExportDeclaration,
    target: ResolvedTarget,
    context: WalkContext
): void {
    for (const namedExport of exportDeclaration.getNamedExports()) {
        seedTargetBinding({
            context,
            target,
            name: namedExport.getName(),
            statement: exportDeclaration,
            reason: 'named-reexport'
        });
    }
}

function processExportDeclaration(exportDeclaration: ExportDeclaration, context: WalkContext): void {
    const target = crossBundleTarget(exportDeclaration, context);
    if (target === undefined) {
        return;
    }
    if (exportDeclaration.isNamespaceExport()) {
        seedAllTargetBindings(context, target, exportDeclaration, 'namespace-reexport');
        return;
    }
    recordNamedReExportSeeds(exportDeclaration, target, context);
}

export function walkCrossBundleStatements(sourceFile: Readonly<SourceFile>, context: WalkContext): void {
    for (const statement of sourceFile.getStatements()) {
        if (TypeScriptMorphNode.isImportDeclaration(statement)) {
            processImportDeclaration(statement, context);
        } else if (TypeScriptMorphNode.isExportDeclaration(statement)) {
            processExportDeclaration(statement, context);
        }
    }
}
