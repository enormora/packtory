import type { Project } from 'ts-morph';
import { createSideEffectClassifier, type SideEffectClassifier } from './side-effect-classifier.ts';
import type { EliminationInput } from './analyzed-bundle.ts';
import { buildReachabilityIndex, type ReachabilityIndex, type ReachabilityInput } from './reachability/reachability.ts';
import type { DeadCodeEliminationTrace } from './trace.ts';
import { loadResources, type LoadedResource } from './load-resource.ts';
import { prepareLoadedResources } from './prepare-loaded-resources.ts';
import { locateSymbols, type SymbolLocation } from './symbol-inspection.ts';

type FileBindings = ReachabilityInput['files'][number];

export type CreateProject = () => Project;

export type LoadedBundle<TInput extends EliminationInput = EliminationInput> = {
    readonly classifySideEffects: SideEffectClassifier;
    readonly input: TInput;
    readonly loaded: readonly LoadedResource[];
    readonly fileBindings: readonly FileBindings[];
    readonly reachability: ReachabilityIndex;
};

type LoadedSymbolInspection<TInput extends EliminationInput> = {
    readonly loaded: LoadedBundle<TInput>;
    readonly locations: readonly SymbolLocation[];
};

function buildFileBindings(loaded: readonly LoadedResource[]): readonly FileBindings[] {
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

function prepareBundle<TInput extends EliminationInput>(
    resources: readonly LoadedResource[],
    input: TInput,
    trace: DeadCodeEliminationTrace
): LoadedBundle<TInput> {
    const loaded = prepareLoadedResources(resources, input, trace);
    const fileBindings = buildFileBindings(loaded);
    const classifySideEffects = createSideEffectClassifier();
    const reachability = buildReachabilityIndex({
        bundleName: input.bundle.name,
        files: fileBindings,
        entryPointFilePaths: input.entryPointFilePaths,
        classifySideEffects,
        trace
    });
    return { input, loaded, fileBindings, reachability, classifySideEffects };
}

export function loadBundle<TInput extends EliminationInput>(
    createProject: CreateProject,
    input: TInput,
    trace: DeadCodeEliminationTrace
): LoadedBundle<TInput> {
    const resources = loadResources(createProject, input.bundle.contents, input.deadCodeElimination.pureImports);
    return prepareBundle(resources, input, trace);
}

export function loadBundleForSymbolInspection<TInput extends EliminationInput>(
    createProject: CreateProject,
    input: TInput,
    trace: NonNullable<DeadCodeEliminationTrace>
): LoadedSymbolInspection<TInput> {
    const resources = loadResources(createProject, input.bundle.contents, input.deadCodeElimination.pureImports);
    const locations = locateSymbols(resources);
    return { loaded: prepareBundle(resources, input, trace), locations };
}
