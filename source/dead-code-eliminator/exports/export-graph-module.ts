import { moduleExportDependencies, type ModuleExportLinks } from './module-export-dependencies.ts';
import { moduleEvaluationDependencies, type ModuleGraphTargets } from './module-evaluation-dependencies.ts';
import type { ModuleGraphAnalysis, ModuleGraphRecord } from './module-graph-analysis.ts';

export type GraphNodes =
    Pick<Map<string, () => readonly string[]>, 'set'> &
    ReadonlyMap<string, () => readonly string[]>;

export type GraphTargets = ModuleGraphTargets & Pick<ModuleExportLinks, 'namespaceTargets'>;

export type GraphModule = {
    readonly record: ModuleGraphRecord;
    readonly exported: (name: string) => string;
    readonly evaluated: () => string;
    readonly binding: (name: string) => string | undefined;
    readonly namespaceTargets: (properties: ReadonlySet<string> | undefined) => readonly string[];
};

export function createGraphModule(
    record: ModuleGraphRecord,
    analysis: ModuleGraphAnalysis,
    nodes: GraphNodes,
    targets: GraphTargets
): GraphModule {
    const { source } = record.model;
    function exported(name: string): string {
        const key = `${record.file.targetFilePath}::@export:${JSON.stringify(name)}`;
        if (!nodes.has(key)) {
            nodes.set(key, function () {
                return moduleExportDependencies(record.model, name, {
                    ...targets,
                    resolveModule: analysis.resolveModule,
                    get demand() {
                        return analysis.demand;
                    }
                });
            });
        }
        return key;
    }
    return {
        record,
        exported,
        evaluated() {
            const key = `${record.file.targetFilePath}::@evaluate`;
            if (!nodes.has(key)) {
                nodes.set(key, function () {
                    return moduleEvaluationDependencies(
                        { model: record.model, bindings: record.file.bindings, effects: record.file.effectStatements },
                        { ...targets, index: analysis.index, resolveModule: analysis.resolveModule }
                    );
                });
            }
            return key;
        },
        binding(name) {
            return record.bindingIdentifiers.get(name);
        },
        namespaceTargets(properties) {
            const names = analysis.index.names(source);
            const selected = names ?? analysis.index.candidates(source);
            return Array
                .from(selected)
                .filter(function (name) {
                    return names === undefined || properties === undefined || properties.has(name);
                })
                .map(exported);
        }
    };
}
