import type { Identifier, SourceFile } from 'ts-morph';
import { localBindingIdentifiers, type ClassifiedFileBindings } from '../reachability/binding-identifier.ts';
import { observeReachableBindings } from '../reachability/binding-observation.ts';
import { readModuleExportModel, type ModuleExportModel } from './module-export-model.ts';
import { createModuleExportIndex, type ModuleExportIndex } from './module-export-index.ts';
import type { ExportTargetResolver } from './module-export-resolver.ts';
import { createNamespaceDemandAnalysis } from './namespace-demand-analysis.ts';
import type { NamespaceDemandAnalysis } from './namespace-demand.ts';
import { createNamespaceReceiverDemand } from './namespace-receiver-demand.ts';

export type ExportGraphInput = {
    readonly files: readonly ClassifiedFileBindings[];
    readonly publicPaths: ReadonlySet<string>;
    readonly observedBindings: ReadonlySet<string> | undefined;
};
export type ModuleGraphRecord = {
    readonly file: ClassifiedFileBindings;
    readonly model: ModuleExportModel;
    readonly bindingIdentifiers: ReadonlyMap<string, string>;
};
export type ModuleGraphAnalysis = {
    readonly records: ReadonlyMap<SourceFile, ModuleGraphRecord>;
    readonly index: ModuleExportIndex;
    readonly demand: NamespaceDemandAnalysis;
    readonly resolveModule: ExportTargetResolver;
};

export function createModuleGraphAnalysis(
    input: ExportGraphInput,
    bindingIsStable: (name: Identifier) => boolean
): ModuleGraphAnalysis {
    const records = new Map(input.files.map(function (file) {
        const source = file.sourceFile.getSourceFile();
        return [ source, {
            file,
            model: readModuleExportModel(source),
            bindingIdentifiers: localBindingIdentifiers(file)
        } ] as const;
    }));
    const byTarget = new Map(input.files.map(function (file) {
        return [ file.targetFilePath, file.sourceFile.getSourceFile() ];
    }));
    const resolveModule: ExportTargetResolver = function (source, specifier) {
        const reference = records.get(source)?.file.referencesBySpecifier.get(specifier);
        return reference?.type === 'local-code' ? byTarget.get(reference.targetFilePath) : undefined;
    };
    const index = createModuleExportIndex(
        Array.from(records.values(), function (record) {
            return record.model;
        }),
        resolveModule
    );
    const publicFiles = new Set(
        input
            .files
            .filter(function (file) {
                return input.publicPaths.has(file.targetFilePath);
            })
            .map(function (file) {
                return file.sourceFile.getSourceFile();
            })
    );
    let demand: NamespaceDemandAnalysis | null = null;
    return {
        records,
        index,
        get demand() {
            demand = demand ?? createNamespaceDemandAnalysis(Array.from(records.keys()), publicFiles, resolveModule, {
                receiverDemand: createNamespaceReceiverDemand(index, resolveModule, bindingIsStable),
                isObserved: observeReachableBindings(input.files, input.observedBindings)
            });
            return demand;
        },
        resolveModule
    };
}
