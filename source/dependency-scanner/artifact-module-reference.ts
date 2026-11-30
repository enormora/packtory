import { packageManifestFilePath } from '../common/package-layout.ts';
import { moduleReferenceKind, type ModuleReference } from './source-file-references.ts';

export type ExternalPackageArtifactModuleReference = {
    readonly type: 'external-package';
    readonly sourceSpecifier: string;
    readonly emittedSpecifier: string;
    readonly packageName: string;
};

type GeneratedManifestArtifactModuleReference = {
    readonly type: 'generated-manifest';
    readonly sourceSpecifier: string;
    readonly emittedSpecifier: string;
    readonly targetFilePath: typeof packageManifestFilePath;
};

export type LinkedCodeArtifactModuleReference = {
    readonly type: 'linked-code';
    readonly sourceSpecifier: string;
    readonly emittedSpecifier: string;
    readonly packageName: string;
    readonly targetFilePath: string;
};

type LocalAssetArtifactModuleReference = {
    readonly type: 'local-asset';
    readonly sourceSpecifier: string;
    readonly emittedSpecifier: string;
    readonly targetFilePath: string;
};

type LocalCodeArtifactModuleReference = {
    readonly type: 'local-code';
    readonly sourceSpecifier: string;
    readonly emittedSpecifier: string;
    readonly targetFilePath: string;
};

type LocalFileArtifactModuleReference = LocalAssetArtifactModuleReference | LocalCodeArtifactModuleReference;

type LocalArtifactModuleReference = GeneratedManifestArtifactModuleReference | LocalFileArtifactModuleReference;

export type ScannedArtifactReference = ExternalPackageArtifactModuleReference | LocalArtifactModuleReference;

export type ArtifactModuleReference = LinkedCodeArtifactModuleReference | ScannedArtifactReference;

export type ArtifactReferenceIndex = Pick<ReadonlyMap<string, ArtifactModuleReference>, 'get' | 'has'>;
export type IndexedArtifactReferences = { readonly referencesBySpecifier: ArtifactReferenceIndex; };

export function indexArtifactReferences<TReference extends ArtifactModuleReference>(
    references: readonly TReference[]
): ReadonlyMap<string, TReference> {
    return new Map(
        references.toReversed().values().map(function (reference) {
            return [ reference.emittedSpecifier, reference ] as const;
        })
    );
}

export function indexLinkedArtifactReferences(
    references: readonly ArtifactModuleReference[]
): ReadonlyMap<string, LinkedCodeArtifactModuleReference> {
    return indexArtifactReferences(references.filter(function (reference) {
        return reference.type === 'linked-code';
    }));
}

export type ExternalModuleReference = Extract<ModuleReference, { readonly kind: 'external-package'; }>;
export type LocalModuleReference = Exclude<ModuleReference, ExternalModuleReference>;
export type LocalModuleSpecifier = Pick<LocalModuleReference, 'emittedSpecifier' | 'kind' | 'sourceSpecifier'>;

type LocalModuleTarget<TTarget> = LocalModuleSpecifier & { readonly target: TTarget; };
export type BoundModuleReference<TTarget> = ExternalModuleReference | LocalModuleTarget<TTarget>;

export function artifactReference<TTarget>(
    reference: BoundModuleReference<TTarget>,
    targetPathFor: (target: TTarget) => string,
    recordExternalReference: (reference: ExternalPackageArtifactModuleReference) => void
): ScannedArtifactReference {
    const { kind: type, sourceSpecifier, emittedSpecifier } = reference;
    if (type === moduleReferenceKind.externalPackage) {
        const externalReference = { type, sourceSpecifier, emittedSpecifier, packageName: reference.packageName };
        recordExternalReference(externalReference);
        return externalReference;
    }
    if (type === moduleReferenceKind.generatedManifest) {
        return { type, sourceSpecifier, emittedSpecifier, targetFilePath: packageManifestFilePath };
    }
    return { type, sourceSpecifier, emittedSpecifier, targetFilePath: targetPathFor(reference.target) };
}
