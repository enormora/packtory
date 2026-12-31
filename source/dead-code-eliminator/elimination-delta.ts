import assert from 'node:assert/strict';
import { z } from 'zod/mini';
import type {
    DependencyReference,
    ExternalDependencies,
    ExternalDependency
} from '../dependency-scanner/external-dependencies.ts';
import type { LinkedBundle, LinkedBundleResource } from '../linker/linked-bundle.ts';
import type { AnalyzedBundle, AnalyzedBundleResource, FileAnalysis } from './analyzed-bundle.ts';

type ReferenceShape = {
    readonly targetFilePath: z.ZodMiniString<string>;
    readonly sourceSpecifier: z.ZodMiniString<string>;
    readonly emittedSpecifier: z.ZodMiniString<string>;
};

const referenceSchema: z.ZodMiniObject<ReferenceShape> = z.object({
    targetFilePath: z.string(),
    sourceSpecifier: z.string(),
    emittedSpecifier: z.string()
});
type DependencyShape = {
    readonly name: z.ZodMiniString<string>;
    readonly references: z.ZodMiniTuple<readonly [typeof referenceSchema], typeof referenceSchema>;
};
type SideEffectShape = {
    readonly line: z.ZodMiniInt;
    readonly kind: z.ZodMiniString<string>;
};

const dependencySchema: z.ZodMiniObject<DependencyShape> = z.object({
    name: z.string(),
    references: z.tuple([ referenceSchema ], referenceSchema)
});
const sideEffectSchema: z.ZodMiniObject<SideEffectShape> = z.object({
    line: z.int().check(z.positive()),
    kind: z.string()
});
type ResourceDeltaShape = {
    readonly targetFilePath: z.ZodMiniString<string>;
    readonly content: z.ZodMiniNullable<z.ZodMiniString<string>>;
    readonly directDependencies: z.ZodMiniArray<z.ZodMiniString<string>>;
    readonly survivingBindings: z.ZodMiniArray<z.ZodMiniString<string>>;
    readonly sideEffectImports: z.ZodMiniArray<z.ZodMiniString<string>>;
    readonly sideEffectStatements: z.ZodMiniArray<typeof sideEffectSchema>;
};

const resourceDeltaSchema: z.ZodMiniObject<ResourceDeltaShape> = z.object({
    targetFilePath: z.string(),
    content: z.nullable(z.string()),
    directDependencies: z.array(z.string()),
    survivingBindings: z.array(z.string()),
    sideEffectImports: z.array(z.string()),
    sideEffectStatements: z.array(sideEffectSchema)
});
const affectedSideEffectPaths = z.readonly(z.array(z.string()));
const sideEffectsFieldSchema: z.ZodMiniUnion<
    readonly [z.ZodMiniLiteral<false>, z.ZodMiniReadonly<z.ZodMiniArray<z.ZodMiniString<string>>>]
> = z.union([ z.literal(false), affectedSideEffectPaths ]);
type EliminationDeltaShape = {
    readonly name: z.ZodMiniString<string>;
    readonly resources: z.ZodMiniArray<typeof resourceDeltaSchema>;
    readonly linkedDependencies: z.ZodMiniArray<typeof dependencySchema>;
    readonly externalDependencies: z.ZodMiniArray<typeof dependencySchema>;
    readonly sideEffectsField: z.ZodMiniNullable<typeof sideEffectsFieldSchema>;
};

export const eliminationDeltaSchema: z.ZodMiniObject<EliminationDeltaShape> = z.object({
    name: z.string(),
    resources: z.array(resourceDeltaSchema),
    linkedDependencies: z.array(dependencySchema),
    externalDependencies: z.array(dependencySchema),
    sideEffectsField: z.nullable(sideEffectsFieldSchema)
});
type EliminationDelta = Readonly<z.output<typeof eliminationDeltaSchema>>;
type ResourceDelta = Readonly<z.output<typeof resourceDeltaSchema>>;

function captureDependencies(dependencies: ExternalDependencies): EliminationDelta['linkedDependencies'] {
    return Array.from(dependencies.values(), function ({ name, references }) {
        const [ first, ...rest ] = references;
        return { name, references: [ first, ...rest ] };
    });
}

export function captureEliminationDelta(source: LinkedBundle, bundle: AnalyzedBundle): EliminationDelta {
    const originalContents = new Map(source.contents.map(function ({ fileDescription }) {
        return [ fileDescription.targetFilePath, fileDescription.content ];
    }));
    return {
        name: bundle.name,
        resources: bundle.contents.map(function ({ fileDescription, analysis, directDependencies }) {
            return {
                targetFilePath: fileDescription.targetFilePath,
                content: originalContents.get(fileDescription.targetFilePath) === fileDescription.content
                    ? null
                    : fileDescription.content,
                directDependencies: Array.from(directDependencies),
                survivingBindings: Array.from(analysis.survivingBindings),
                sideEffectImports: Array.from(analysis.sideEffectImports),
                sideEffectStatements: Array.from(analysis.sideEffectStatements)
            };
        }),
        linkedDependencies: captureDependencies(bundle.linkedBundleDependencies),
        externalDependencies: captureDependencies(bundle.externalDependencies),
        sideEffectsField: bundle.sideEffectsField ?? null
    };
}

function referenceKey(reference: DependencyReference): string {
    return JSON.stringify([ reference.targetFilePath, reference.sourceSpecifier, reference.emittedSpecifier ]);
}

function restoreDependencies(
    original: ExternalDependencies,
    retained: Readonly<EliminationDelta['linkedDependencies']>
): ExternalDependencies {
    const restored = new Map<string, ExternalDependency>();
    for (const { name, references: retainedReferences } of retained) {
        const [ first, ...rest ] = retainedReferences;
        const source = original.get(name);
        assert.ok(source !== undefined && !restored.has(name));
        const references = new Map(source.references.map(function (reference) {
            return [ referenceKey(reference), reference ];
        }));
        function restoreReference(reference: DependencyReference): DependencyReference {
            const key = referenceKey(reference);
            const owned = references.get(key);
            assert.ok(owned !== undefined);
            references.delete(key);
            return owned;
        }
        restored.set(name, { name, references: [ restoreReference(first), ...rest.map(restoreReference) ] });
    }
    return restored;
}

function restoreResource(source: LinkedBundleResource, delta: ResourceDelta): AnalyzedBundleResource {
    const analysis: FileAnalysis = {
        survivingBindings: new Set(delta.survivingBindings),
        sideEffectImports: new Set(delta.sideEffectImports),
        sideEffectStatements: delta.sideEffectStatements
    };
    const directDependencies = new Set(delta.directDependencies);
    assert.ok(directDependencies.isSubsetOf(source.directDependencies));
    const content = delta.content ?? source.fileDescription.content;
    if (source.isGeneratedManifest) {
        assert.equal(content, source.fileDescription.content);
        return { ...source, analysis };
    }
    const fileDescription = { ...source.fileDescription, content };
    return source.isExplicitlyIncluded
        ? { ...source, analysis, fileDescription }
        : { ...source, directDependencies, analysis, fileDescription };
}

function restoreResources(
    source: LinkedBundle,
    resources: readonly ResourceDelta[]
): readonly AnalyzedBundleResource[] {
    const originals = new Map(source.contents.map(function (resource, position) {
        return [ resource.fileDescription.targetFilePath, { resource, position } ];
    }));
    assert.equal(originals.size, source.contents.length);
    let previousPosition = -1;
    return resources.map(function (delta) {
        const original = originals.get(delta.targetFilePath);
        assert.ok(
            original !== undefined && original.position > previousPosition,
            'Elimination cache resource is not owned in order'
        );
        previousPosition = original.position;
        return restoreResource(original.resource, delta);
    });
}

export function restoreEliminationDelta(source: LinkedBundle, delta: EliminationDelta): AnalyzedBundle {
    assert.equal(source.name, delta.name);
    const contents = restoreResources(source, delta.resources);
    const linkedBundleDependencies = restoreDependencies(source.linkedBundleDependencies, delta.linkedDependencies);
    return {
        ...source,
        contents,
        linkedBundleDependencies,
        externalDependencies: restoreDependencies(source.externalDependencies, delta.externalDependencies),
        substitutedInputFilePathsByPackageName: new Map(
            source.substitutedInputFilePathsByPackageName.entries().filter(
                function ([ name ]) {
                    return linkedBundleDependencies.has(name);
                }
            )
        ),
        sideEffectsField: delta.sideEffectsField ?? undefined
    };
}
