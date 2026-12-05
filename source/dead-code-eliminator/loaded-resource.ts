import type { LinkedBundleResource, LinkedDiscoveredResource } from '../linker/linked-bundle.ts';
import type { SourcePreparation } from '../source-transformation/source-preparation.ts';
import type { BindingDescriptor } from './reachability/binding-extractor.ts';
import type { FileBindings } from './reachability/binding-identifier.ts';

export type CodeResourceSource = SourcePreparation & {
    readonly resource: LinkedDiscoveredResource;
};

export type LoadedCodeResource = CodeResourceSource & {
    readonly bindings: readonly BindingDescriptor[];
};

export type LoadedNonCodeResource = {
    readonly resource: LinkedBundleResource;
    readonly sourceFile: undefined;
};

export type LoadedResource = LoadedCodeResource | LoadedNonCodeResource;

export function buildFileBindings(loaded: readonly LoadedResource[]): readonly FileBindings[] {
    const result: FileBindings[] = [];
    for (const entry of loaded) {
        if (entry.sourceFile !== undefined) {
            result.push({
                inputFilePath: entry.resource.fileDescription.inputFilePath,
                parsedInputFilePath: entry.sourceFile.getFilePath(),
                targetFilePath: entry.resource.fileDescription.targetFilePath,
                moduleReferences: entry.resource.moduleReferences,
                sourceFile: entry.sourceFile,
                originalLineFor: entry.originalLineFor,
                bindings: entry.bindings
            });
        }
    }
    return result;
}
