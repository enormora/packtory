export const moduleReferenceKind = {
    externalPackage: 'external-package',
    generatedManifest: 'generated-manifest',
    localAsset: 'local-asset',
    localCode: 'local-code'
} as const;

type ExternalReference = {
    readonly kind: typeof moduleReferenceKind.externalPackage;
    readonly packageName: string;
    readonly sourceSpecifier: string;
    readonly emittedSpecifier: string;
};

type ManifestReference = {
    readonly kind: typeof moduleReferenceKind.generatedManifest;
    readonly filePath: string;
    readonly sourceSpecifier: string;
    readonly emittedSpecifier: string;
};

export type LocalAssetPath = `${string}.json` | `${string}.wasm`;

type AssetReference = {
    readonly kind: typeof moduleReferenceKind.localAsset;
    readonly filePath: LocalAssetPath;
    readonly sourceSpecifier: string;
    readonly emittedSpecifier: string;
};

type CodeReference = {
    readonly kind: typeof moduleReferenceKind.localCode;
    readonly filePath: string;
    readonly sourceSpecifier: string;
    readonly emittedSpecifier: string;
};

export type ModuleReference = AssetReference | CodeReference | ExternalReference | ManifestReference;
