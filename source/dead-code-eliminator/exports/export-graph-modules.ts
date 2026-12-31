import type { Node as TypeScriptMorphNode, SourceFile, ExportDeclaration } from 'ts-morph';
import { isDefined } from 'remeda';
import { isTypeOnlyImport } from '../import-binding.ts';
import type { ModuleGraphAnalysis } from './module-graph-analysis.ts';
import { resolveImportedExport } from './module-export-resolver.ts';
import { namespaceDeclarationOf } from './namespace-declaration.ts';
import { resolveNamespaceImport } from './namespace-export-value.ts';
import { createGraphModule, type GraphNodes, type GraphTargets, type GraphModule } from './export-graph-module.ts';

export type ExportGraphModules = {
    readonly modules: ReadonlyMap<SourceFile | undefined, GraphModule>;
    readonly nodes: ReadonlyMap<string, () => readonly string[]>;
    readonly targets: GraphTargets;
    readonly materialize: () => void;
    readonly importedTargets: (declaration: TypeScriptMorphNode) => readonly string[] | undefined;
    readonly namespaceBindingTargets: (declaration: TypeScriptMorphNode) => readonly string[];
    readonly declarationTargets: (declaration: ExportDeclaration) => readonly string[] | undefined;
};

function isRuntimeExportDeclaration(declaration: ExportDeclaration): boolean {
    return !declaration.getSourceFile().isDeclarationFile() && !declaration.isTypeOnly() &&
        declaration.getNamedExports().every(function (specifier) {
            return !specifier.isTypeOnly();
        });
}

export function createExportGraphModules(analysis: ModuleGraphAnalysis): ExportGraphModules {
    const nodes: GraphNodes = new Map();
    const modules = new Map<SourceFile | undefined, GraphModule>();
    const targets: GraphTargets = {
        exported(source, name) {
            return modules.get(source)?.exported(name);
        },
        evaluated(source) {
            return modules.get(source)?.evaluated();
        },
        binding(source, name) {
            return modules.get(source)?.binding(name);
        },
        namespaceTargets(source, properties) {
            return modules.get(source)?.namespaceTargets(properties) ?? [];
        }
    };
    analysis.records.forEach(function (record, source) {
        modules.set(source, createGraphModule(record, analysis, nodes, targets));
    });
    return {
        modules,
        nodes,
        targets,
        materialize() {
            nodes.forEach(function (read, key) {
                const neighbors = read();
                nodes.set(key, function () {
                    return neighbors;
                });
            });
        },
        importedTargets(declaration) {
            if (declaration.getSourceFile().isDeclarationFile() || isTypeOnlyImport(declaration)) {
                return undefined;
            }
            const request = resolveImportedExport(declaration, analysis.resolveModule);
            if (request === undefined) {
                return undefined;
            }
            return request.name === undefined
                ? []
                : [ targets.exported(request.source, request.name) ].filter(isDefined);
        },
        namespaceBindingTargets(declaration) {
            const namespace = namespaceDeclarationOf(declaration);
            if (
                namespace === undefined || namespace.getSourceFile().isDeclarationFile() || isTypeOnlyImport(namespace)
            ) {
                return [];
            }
            const source = resolveNamespaceImport(namespace, analysis.index.models, analysis.resolveModule);
            return modules.get(source)?.namespaceTargets(analysis.demand.properties(namespace)) ?? [];
        },
        declarationTargets(declaration) {
            const module = modules.get(declaration.getSourceFile());
            if (module === undefined || !isRuntimeExportDeclaration(declaration)) {
                return undefined;
            }
            const namespace = declaration.getNamespaceExport();
            if (namespace !== undefined) {
                return [ module.exported(namespace.getName()) ];
            }
            if (declaration.isNamespaceExport()) {
                return module.namespaceTargets(undefined);
            }
            return declaration.getNamedExports().map(function (specifier) {
                return module.exported((specifier.getAliasNode() ?? specifier.getNameNode()).compilerNode.text);
            });
        }
    };
}
