import type { EliminationInput } from './analyzed-bundle.ts';
import type { LoadedResource, LoadedCodeResource } from './loaded-resource.ts';
import { extractTopLevelBindings, type BindingDescriptor } from './reachability/binding-extractor.ts';
import { bindingIdentifier } from './reachability/binding-identifier.ts';
import type { DeadCodeEliminationTrace } from './trace.ts';
import { prepareLoadedExports } from './exports/loaded-export-preparation.ts';
import { prepareRuntimeResources } from './prepare-runtime-resources.ts';

function recordRemovedBindings(
    entry: LoadedCodeResource,
    bindings: readonly BindingDescriptor[],
    bundleName: string,
    trace: NonNullable<DeadCodeEliminationTrace>
): void {
    const remaining = new Set(bindings.map(function (binding) {
        return binding.name;
    }));
    for (const { name } of entry.bindings) {
        if (!remaining.has(name)) {
            trace.collector.record({
                type: 'binding-removed',
                bundleName,
                inputFilePath: entry.resource.fileDescription.inputFilePath,
                bindingIdentifier: bindingIdentifier(entry.resource.fileDescription.targetFilePath, name)
            });
        }
    }
}

export function prepareLoadedResources(
    loaded: readonly LoadedResource[],
    input: EliminationInput,
    trace: DeadCodeEliminationTrace
): readonly LoadedResource[] {
    if (!input.deadCodeElimination.enabled) {
        return loaded;
    }
    prepareLoadedExports(loaded);
    return prepareRuntimeResources(loaded).map(function (entry) {
        if (entry.sourceFile === undefined) {
            return entry;
        }
        const bindings = extractTopLevelBindings(entry.sourceFile);
        if (trace !== undefined) {
            recordRemovedBindings(entry, bindings, input.bundle.name, trace);
        }
        return { ...entry, bindings };
    });
}
