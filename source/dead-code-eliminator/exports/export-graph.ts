import { bindingIdentifier } from '../reachability/binding-identifier.ts';
import { bindingValueIsStable } from '../binding-stability.ts';
import { createModuleGraphAnalysis, type ExportGraphInput } from './module-graph-analysis.ts';
import { resolveImportedExport } from './module-export-resolver.ts';
import { dynamicImportDependencies } from './dynamic-import-dependency.ts';
import { createExportGraphModules } from './export-graph-modules.ts';
import { collectBindingDependencies } from './binding-dependencies.ts';
import type { ExportGraph } from './module-export-model.ts';
import type { GraphModule } from './export-graph-module.ts';

export function createExportGraph(input: ExportGraphInput): ExportGraph {
    const analysis = createModuleGraphAnalysis(input, bindingValueIsStable);
    const graph = createExportGraphModules(analysis);
    const { index, resolveModule } = analysis;
    const external = new Map<string, readonly [evaluation: string, exported: string]>();

    function registerModule(module: GraphModule): void {
        const { file, model } = module.record;
        const { source } = model;
        const evaluation = module.evaluated();
        index.candidates(source).forEach(function (name) {
            external.set(bindingIdentifier(file.targetFilePath, name), [ evaluation, module.exported(name) ]);
        });
        file.bindings.forEach(function (descriptor) {
            const request = resolveImportedExport(descriptor.declarationNode, resolveModule);
            if (request?.name !== undefined) {
                graph.targets.exported(request.source, request.name);
            }
        });
    }

    graph.modules.forEach(registerModule);
    graph.materialize();
    return {
        nodes: graph.nodes,
        importedTargets: graph.importedTargets,
        namespaceBindingTargets: graph.namespaceBindingTargets,
        declarationTargets: graph.declarationTargets,
        bindingDependencies(identifier) {
            return collectBindingDependencies(identifier, graph.nodes);
        },
        externalTargets(seed) {
            return external.get(seed) ?? [];
        },
        owns(source) {
            return graph.modules.has(source) && !source.isDeclarationFile();
        },
        roots() {
            return Array
                .from(graph.modules.values())
                .filter(function (module): boolean {
                    return input.publicPaths.has(module.record.file.targetFilePath);
                })
                .flatMap(function (module) {
                    const { source } = module.record.model;
                    const names = index.names(source) ?? index.candidates(source);
                    return [ module.evaluated(), ...Array.from(names, module.exported) ];
                });
        },
        dynamicTargets(call) {
            return dynamicImportDependencies(call, {
                ...graph.targets,
                resolveModule,
                sources: Array.from(graph.modules.values(), function (module) {
                    return module.record.model.source;
                })
            });
        },
        survivingExports(reachable) {
            return new Map(
                Array.from(graph.modules.values()).flatMap(function (module) {
                    const { source } = module.record.model;
                    if (index.names(source) === undefined) {
                        return [];
                    }
                    const surviving = new Set(
                        Array.from(index.candidates(source)).filter(function (name) {
                            return reachable.has(module.exported(name));
                        })
                    );
                    return [ [ module.record.file.targetFilePath, surviving ] ] as const;
                })
            );
        }
    };
}
