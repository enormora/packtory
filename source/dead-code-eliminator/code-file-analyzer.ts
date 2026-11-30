import type { TextTransformMap } from '../source-transformation/text-edits.ts';
import type { SideEffectClassifier } from './side-effect-classifier.ts';
import { createEmptyFileAnalysis, type AnalyzedBundleResource, type FileAnalysis } from './analyzed-bundle.ts';
import type { LoadedCodeResource, LoadedResource } from './load-resource.ts';
import { bindingIdentifier } from './reachability/binding-identifier.ts';
import type { DeadCodeEliminationTrace } from './trace.ts';
import { applyRemovalPlan } from './transform/declaration-remover.ts';

type AnalysisDetails = {
    readonly bundleName: string;
    readonly classifySideEffects: SideEffectClassifier;
    readonly trace: DeadCodeEliminationTrace;
};

type DisabledTransformations = {
    readonly transformationsEnabled: false;
    readonly reachable?: never;
    readonly survivingExports?: never;
};

type EnabledTransformations = {
    readonly transformationsEnabled: true;
    readonly reachable: ReadonlySet<string>;
    readonly survivingExports: ReadonlyMap<string, ReadonlySet<string>>;
};

type TransformationContext = AnalysisDetails & EnabledTransformations;
export type AnalysisContext = AnalysisDetails & (DisabledTransformations | EnabledTransformations);

export type AnalyzedResourceOutput = {
    readonly resource: AnalyzedBundleResource;
    readonly transforms: readonly TextTransformMap[];
};

const noTransforms: readonly [] = [];

function allBindingNamesFor(loaded: LoadedCodeResource): ReadonlySet<string> {
    const names = new Set<string>();
    for (const binding of loaded.bindings) {
        names.add(binding.name);
    }
    return names;
}

function reachableBindingsFor(loaded: LoadedCodeResource, reachable: ReadonlySet<string>): ReadonlySet<string> {
    const { targetFilePath } = loaded.resource.fileDescription;
    return new Set(
        loaded.bindings.flatMap(function (binding) {
            return reachable.has(bindingIdentifier(targetFilePath, binding.name)) ? binding.name : [];
        })
    );
}

function transformSourceFile(
    loaded: LoadedCodeResource,
    context: TransformationContext,
    surviving: ReadonlySet<string>
): TextTransformMap {
    return applyRemovalPlan(loaded.sourceFile, {
        bundleName: context.bundleName,
        inputFilePath: loaded.resource.fileDescription.inputFilePath,
        targetFilePath: loaded.resource.fileDescription.targetFilePath,
        survivingNames: surviving,
        survivingExportNames: context.survivingExports.get(loaded.resource.fileDescription.targetFilePath),
        trace: context.trace
    });
}

function codeAnalysis(
    survivingBindings: ReadonlySet<string>,
    sideEffectStatements: FileAnalysis['sideEffectStatements']
): FileAnalysis {
    return { survivingBindings, sideEffectStatements, sideEffectImports: new Set<string>() };
}

function withoutTransforms(loaded: LoadedResource, analysis: FileAnalysis): AnalyzedResourceOutput {
    return { resource: { ...loaded.resource, analysis }, transforms: noTransforms };
}

function transformAnalyzedResource(
    loaded: LoadedCodeResource,
    context: TransformationContext,
    analysis: FileAnalysis
): AnalyzedResourceOutput {
    const transformation = transformSourceFile(loaded, context, analysis.survivingBindings);
    const { transformedCode } = transformation;
    if (transformedCode === loaded.resource.fileDescription.content) {
        return withoutTransforms(loaded, analysis);
    }
    return {
        resource: {
            ...loaded.resource,
            fileDescription: { ...loaded.resource.fileDescription, content: transformedCode },
            analysis
        },
        transforms: [ ...loaded.transformations, transformation ]
    };
}

export function buildAnalyzedResource(loaded: LoadedResource, context: AnalysisContext): AnalyzedResourceOutput {
    if (loaded.sourceFile === undefined) {
        return withoutTransforms(loaded, createEmptyFileAnalysis());
    }
    const sideEffectStatements = context.classifySideEffects(loaded.sourceFile).map(function (effect) {
        return { line: loaded.originalLineFor(effect.statement), kind: effect.kind };
    });
    if (!context.transformationsEnabled) {
        return withoutTransforms(loaded, codeAnalysis(allBindingNamesFor(loaded), sideEffectStatements));
    }
    const survivingBindings = reachableBindingsFor(loaded, context.reachable);
    const analysis = codeAnalysis(survivingBindings, sideEffectStatements);
    return transformAnalyzedResource(loaded, context, analysis);
}
