import type { SourceFile } from 'ts-morph';
import type { ExportTargetResolver } from './module-export-resolver.ts';
import { namespaceConsumerDemand } from './namespace-consumer-demand.ts';
import { collectNamespaceConsumers } from './namespace-consumers.ts';
import {
    allNamespaceProperties,
    mergeNamespaceDemand,
    noNamespaceProperties,
    type NamespaceDemand,
    type NamespaceDemandLookup
} from './namespace-demand.ts';

export type ExportedNamespace = { readonly source: SourceFile; readonly name: string; };

type ExportedNamespaceDemand = (exported: ExportedNamespace, lookup: NamespaceDemandLookup) => NamespaceDemand;

export function createExportedNamespaceDemand(
    analyzedFiles: ReadonlySet<SourceFile>,
    publicFiles: ReadonlySet<SourceFile>,
    resolveModule: ExportTargetResolver
): ExportedNamespaceDemand {
    const incoming = collectNamespaceConsumers(analyzedFiles, resolveModule);
    return function ({ source, name }, lookup) {
        if (!analyzedFiles.has(source) || publicFiles.has(source) || incoming.unknownDynamic) {
            return allNamespaceProperties;
        }
        const consumers = incoming.consumers.get(source) ?? [];
        return consumers.reduce<NamespaceDemand>(function (demand, consumer) {
            return mergeNamespaceDemand(demand, namespaceConsumerDemand(consumer, name, lookup));
        }, noNamespaceProperties);
    };
}
