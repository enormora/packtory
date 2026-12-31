import { Node as TypeScriptMorphNode, type Expression, type SourceFile } from 'ts-morph';
import { constantStatement } from '../evaluation/constant-binding.ts';
import { declarationOf } from '../evaluation/resolved-declaration.ts';
import { unwrapExpression } from '../expression-unwrapping.ts';
import { followChain } from '../successor-chain.ts';
import type { BindingDescriptor } from '../reachability/binding-extractor.ts';
import type { ModuleExportEntry, ModuleExportModel } from './module-export-model.ts';
import {
    resolveImportedExport,
    resolveModuleExport,
    type ExportTargetResolver,
    type ImportedExport
} from './module-export-resolver.ts';

type ExportSearch = {
    readonly model: ModuleExportModel;
    readonly entry: ModuleExportEntry;
    readonly binding?: never;
    readonly namespace?: never;
};
type BindingSearch = {
    readonly model: ModuleExportModel;
    readonly binding: BindingDescriptor;
    readonly namespace?: never;
};
type NamespaceValue = { readonly namespace: SourceFile; };
type NamespaceSearch = BindingSearch | ExportSearch | NamespaceValue;
type NamespaceContext = {
    readonly models: ReadonlyMap<SourceFile, ModuleExportModel>;
    readonly resolveModule: ExportTargetResolver;
};

function exportSearch(source: SourceFile, name: string, context: NamespaceContext): ExportSearch | undefined {
    const model = context.models.get(source);
    if (model === undefined) {
        return undefined;
    }
    const entry = model.entries.get(name);
    return entry === undefined ? undefined : { model, entry };
}

function importedSearch(request: ImportedExport | undefined, context: NamespaceContext): NamespaceSearch | undefined {
    if (request === undefined) {
        return undefined;
    }
    return request.name === undefined
        ? { namespace: request.source }
        : exportSearch(request.source, request.name, context);
}

function namespaceInitializer(declaration: TypeScriptMorphNode): Expression | undefined {
    if (TypeScriptMorphNode.isExportAssignment(declaration)) {
        return declaration.getExpression();
    }
    return TypeScriptMorphNode.isVariableDeclaration(declaration) && Boolean(constantStatement(declaration))
        ? declaration.getInitializer()
        : undefined;
}

function localBindingSearch(
    declaration: TypeScriptMorphNode | undefined,
    model: ModuleExportModel
): BindingSearch | undefined {
    const binding = Array.from(model.locals.values()).find(function (candidate) {
        return candidate.declarationNode === declaration;
    });
    return binding === undefined ? undefined : { model, binding };
}

function followExpression(model: ModuleExportModel, expression: Expression | undefined): BindingSearch | undefined {
    const value = unwrapExpression(expression);
    return localBindingSearch(value === undefined ? undefined : declarationOf(value), model);
}

function followBinding(search: BindingSearch, context: NamespaceContext): NamespaceSearch | undefined {
    const { binding } = search;
    const imported = resolveImportedExport(binding.declarationNode, context.resolveModule);
    if (imported !== undefined) {
        return importedSearch(imported, context);
    }
    const expression = namespaceInitializer(binding.declarationNode);
    return followExpression(search.model, expression);
}

function followExport(search: ExportSearch, context: NamespaceContext): NamespaceSearch | undefined {
    const { model, entry } = search;
    if (entry.kind === 'local') {
        const binding = model.locals.get(entry.local);
        return binding === undefined ? undefined : { model, binding };
    }
    if (entry.kind === 'anonymous' || entry.specifier === undefined) {
        return undefined;
    }
    const name = entry.kind === 'namespace' ? undefined : entry.name;
    return importedSearch(resolveModuleExport(model.source, entry.specifier, name, context.resolveModule), context);
}

function initialSearch(
    declaration: TypeScriptMorphNode | undefined,
    context: NamespaceContext
): NamespaceSearch | undefined {
    const imported = importedSearch(resolveImportedExport(declaration, context.resolveModule), context);
    if (imported !== undefined) {
        return imported;
    }
    if (!TypeScriptMorphNode.isVariableDeclaration(declaration)) {
        return undefined;
    }
    const model = context.models.get(declaration.getSourceFile());
    if (model === undefined) {
        return undefined;
    }
    return localBindingSearch(declaration, model);
}

function followSearch(search: NamespaceSearch, context: NamespaceContext): NamespaceSearch | undefined {
    if (search.namespace !== undefined) {
        return undefined;
    }
    return search.binding === undefined ? followExport(search, context) : followBinding(search, context);
}

function resolveNamespaceSearch(
    initial: NamespaceSearch | undefined,
    context: NamespaceContext
): SourceFile | undefined {
    const searches = followChain(initial, {
        identityOf(search) {
            return search.namespace ?? search.binding ?? search.entry;
        },
        successorOf(search) {
            return followSearch(search, context);
        }
    });
    return Array.from(searches).at(-1)?.namespace;
}

export function resolveNamespaceImport(
    declaration: TypeScriptMorphNode | undefined,
    models: ReadonlyMap<SourceFile, ModuleExportModel>,
    resolveModule: ExportTargetResolver
): SourceFile | undefined {
    const context = { models, resolveModule };
    return resolveNamespaceSearch(initialSearch(declaration, context), context);
}

export function resolveNamespaceExport(
    source: SourceFile,
    name: string,
    models: ReadonlyMap<SourceFile, ModuleExportModel>,
    resolveModule: ExportTargetResolver
): SourceFile | undefined {
    const context = { models, resolveModule };
    return resolveNamespaceSearch(exportSearch(source, name, context), context);
}
