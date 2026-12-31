import type { SourceFile } from 'ts-morph';
import { isDefined } from 'remeda';
import type { ModuleExportModel } from './module-export-model.ts';
import type { ExportTargetResolver } from './module-export-resolver.ts';
import type { ModuleGraphTargets } from './module-evaluation-dependencies.ts';
import type { NamespaceDemandAnalysis } from './namespace-demand-analysis.ts';

export type ModuleExportLinks = Pick<ModuleGraphTargets, 'binding' | 'exported'> & {
    readonly resolveModule: ExportTargetResolver;
    readonly namespaceTargets: (source: SourceFile, properties: ReadonlySet<string> | undefined) => readonly string[];
    readonly demand: NamespaceDemandAnalysis;
};

function starDependencies(model: ModuleExportModel, name: string, links: ModuleExportLinks): readonly string[] {
    if (name === 'default') {
        return [];
    }
    return model
        .stars
        .map(function (star) {
            const target = star.specifier === undefined ? undefined : links.resolveModule(model.source, star.specifier);
            return target === undefined ? undefined : links.exported(target, name);
        })
        .filter(isDefined);
}

function namespaceDependencies(
    model: ModuleExportModel,
    name: string,
    specifier: string | undefined,
    links: ModuleExportLinks
): readonly string[] {
    const target = specifier === undefined ? undefined : links.resolveModule(model.source, specifier);
    return target === undefined
        ? []
        : links.namespaceTargets(target, links.demand.exportProperties(model.source, name));
}

export function moduleExportDependencies(
    model: ModuleExportModel,
    name: string,
    links: ModuleExportLinks
): readonly string[] {
    const entry = model.entries.get(name);
    if (entry === undefined) {
        return starDependencies(model, name, links);
    }
    if (entry.kind === 'local') {
        return [ links.binding(model.source, entry.local) ].filter(isDefined);
    }
    if (entry.kind === 'forward') {
        return [ links.exported(links.resolveModule(model.source, entry.specifier), entry.name) ].filter(isDefined);
    }
    return entry.kind === 'namespace' ? namespaceDependencies(model, name, entry.specifier, links) : [];
}
