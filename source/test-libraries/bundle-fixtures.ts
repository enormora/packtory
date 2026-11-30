import { createFactory } from '@enormora/objectory';
import type { Except } from 'type-fest';
import { packageManifestFilePath } from '../common/package-layout.ts';
import {
    createEmptyFileAnalysis,
    type AnalyzedBundle,
    type AnalyzedBundleResource,
    type FileAnalysis
} from '../dead-code-eliminator/analyzed-bundle.ts';
import type { ExternalDependency } from '../dependency-scanner/external-dependencies.ts';
import type { LinkedBundle, LinkedDiscoveredResource } from '../linker/linked-bundle.ts';
import {
    bindPackageRootLayout,
    type PackageRootLayout,
    type SurfaceSource
} from '../package-surface/manifest-surface.ts';
import type { BundleResource, ResolvedContent, RootFileDescription } from '../resource-resolver/resolved-bundle.ts';
import type { VersionedBundle, VersionedBundleWithManifest } from '../version-manager/versioned-bundle.ts';
import { inferredModuleReferences } from './module-reference-fixtures.ts';

export type BundleFixtureLinkedBundle = LinkedBundle;
export type BundleFixtureVersionedBundleWithManifest = VersionedBundleWithManifest;

type TransferableFileDescription = BundleResource['fileDescription'];

const transferableFileDescriptionFactory = createFactory<TransferableFileDescription>(function () {
    return {
        content: '',
        isExecutable: false,
        inputFilePath: '',
        targetFilePath: ''
    };
});

type GeneratedManifestFile = VersionedBundleWithManifest['manifestFile'];

const manifestFileFactory = createFactory<GeneratedManifestFile>(function () {
    return {
        content: '',
        isExecutable: false,
        filePath: packageManifestFilePath
    };
});

function fixtureTargetFilePath(filePath: string): string {
    return filePath.startsWith('/source/') ? filePath.slice('/source/'.length) : filePath.replace(/^\//u, '');
}

type BundlePackageManifestFixture = {
    readonly name: string;
    readonly version: string;
    readonly dependencies?: Readonly<Record<string, string>>;
    readonly repository?: string | { readonly type: string; readonly url: string; readonly directory?: string; };
};

const bundlePackageManifestFactory = createFactory<BundlePackageManifestFixture>(function () {
    return {
        name: '',
        version: ''
    };
});

function createDefaultRoot(): RootFileDescription {
    return {
        javaScript: transferableFileDescriptionFactory.build({
            inputFilePath: '/source/index.js',
            targetFilePath: 'index.js'
        }),
        declarationFile: transferableFileDescriptionFactory.build({
            inputFilePath: '/source/index.d.ts',
            targetFilePath: 'index.d.ts'
        })
    };
}

function createDefaultRoots(): Readonly<Record<string, RootFileDescription>> {
    return { main: createDefaultRoot() };
}

function createDefaultSurface(roots: Readonly<Record<string, RootFileDescription>>): SurfaceSource['surface'] {
    const [ first ] = Object.keys(roots);
    return first === undefined ? { mode: 'files' } : { mode: 'implicit', defaultModuleRoot: first };
}

export function externalDependencyAtPaths(
    name: string,
    targetFilePaths: readonly [string, ...(readonly string[])]
): ExternalDependency {
    function reference(targetFilePath: string): ExternalDependency['references'][number] {
        return { targetFilePath, sourceSpecifier: name, emittedSpecifier: name };
    }
    const [ first, ...remaining ] = targetFilePaths;
    return { name, references: [ reference(first), ...remaining.map(reference) ] };
}

export function externalDependency(
    name: string,
    sourcePaths: readonly [string, ...(readonly string[])] = [ '/source/index.js' ]
): ExternalDependency {
    const [ first, ...remaining ] = sourcePaths;
    return externalDependencyAtPaths(name, [ fixtureTargetFilePath(first), ...remaining.map(fixtureTargetFilePath) ]);
}

type BundleResourceOverrides = {
    readonly content?: string;
    readonly targetFilePath?: string;
    readonly directDependencies?: ReadonlySet<string>;
    readonly moduleReferences?: ResolvedContent['moduleReferences'];
    readonly isExplicitlyIncluded?: boolean;
};

function bundleResourceContent(overrides: BundleResourceOverrides): string {
    return overrides.content ?? '';
}

function bundleResourceTargetFilePath(inputFilePath: string, overrides: BundleResourceOverrides): string {
    return overrides.targetFilePath ?? fixtureTargetFilePath(inputFilePath);
}

function bundleResourceDirectDependencies(overrides: BundleResourceOverrides): ReadonlySet<string> {
    return new Set(Array.from(overrides.directDependencies ?? []).map(fixtureTargetFilePath));
}

function bundleResourceModuleReferences(
    inputFilePath: string,
    targetFilePath: string,
    content: string,
    overrides: BundleResourceOverrides
): ResolvedContent['moduleReferences'] {
    return overrides.moduleReferences ?? inferredModuleReferences(inputFilePath, targetFilePath, content);
}

type PhysicalBundleResource = Exclude<ResolvedContent, { readonly isGeneratedManifest: true; }>;
type DiscoveredBundleResource = Extract<PhysicalBundleResource, { readonly isExplicitlyIncluded: false; }>;

export function bundleResource(
    inputFilePath: string,
    overrides?: BundleResourceOverrides & { readonly isExplicitlyIncluded?: false; }
): DiscoveredBundleResource;
export function bundleResource(inputFilePath: string, overrides: BundleResourceOverrides): PhysicalBundleResource;
export function bundleResource(
    inputFilePath: string,
    overrides: BundleResourceOverrides = {}
): PhysicalBundleResource {
    const content = bundleResourceContent(overrides);
    const targetFilePath = bundleResourceTargetFilePath(inputFilePath, overrides);
    const fileDescription = transferableFileDescriptionFactory.build({ content, inputFilePath, targetFilePath });
    if (overrides.isExplicitlyIncluded === true) {
        return {
            fileDescription,
            directDependencies: new Set<never>(),
            moduleReferences: [],
            isExplicitlyIncluded: true
        };
    }
    return {
        fileDescription,
        directDependencies: bundleResourceDirectDependencies(overrides),
        moduleReferences: bundleResourceModuleReferences(inputFilePath, targetFilePath, content, overrides),
        isExplicitlyIncluded: false
    };
}

type GeneratedManifestResource = Extract<ResolvedContent, { readonly isGeneratedManifest: true; }>;

export function generatedManifestResource(inputFilePath: string, content: string): GeneratedManifestResource {
    return {
        fileDescription: { content, inputFilePath, targetFilePath: 'package.json', isExecutable: false },
        directDependencies: new Set<never>(),
        moduleReferences: [],
        isExplicitlyIncluded: false,
        isGeneratedManifest: true
    };
}

export function analyzedGeneratedManifest(
    inputFilePath: string,
    content: string
): Extract<AnalyzedBundleResource, { readonly isGeneratedManifest: true; }> {
    return {
        ...generatedManifestResource(inputFilePath, content),
        isSubstituted: false,
        analysis: createEmptyFileAnalysis()
    };
}

type NamedFixtureRoots<TRoot> = Pick<SurfaceSource, 'name' | 'surface'> & {
    readonly roots: Readonly<Record<string, TRoot>>;
};

type BoundFixture<T> = Pick<T, Exclude<keyof T, 'roots' | 'surface'>>;

export function bindFixtureRoots<const TBundle, TRoot extends SurfaceSource['roots'][string] = never>(
    bundle: NamedFixtureRoots<TRoot> & TBundle
): BoundFixture<NamedFixtureRoots<TRoot> & TBundle> & {
    readonly rootLayout: PackageRootLayout<TRoot>;
} {
    const { roots, surface, ...fields } = bundle;
    return { ...fields, rootLayout: bindPackageRootLayout({ name: fields.name, roots, surface }) };
}

type RootLayoutOverrides = {
    readonly roots?: Readonly<Record<string, RootFileDescription>>;
    readonly surface?: SurfaceSource['surface'];
};

export function linkedBundle(overrides: Partial<LinkedBundle> & RootLayoutOverrides = {}): LinkedBundle {
    const { name = 'package-a', rootLayout, roots, surface, ...bundle } = overrides;
    const configuredRoots = roots ?? createDefaultRoots();
    return {
        name,
        exportPackageManifest: undefined,
        contents: [],
        rootLayout: rootLayout ?? bindPackageRootLayout({
            name,
            roots: configuredRoots,
            surface: surface ?? createDefaultSurface(configuredRoots)
        }),
        linkedBundleDependencies: new Map(),
        substitutedInputFilePathsByPackageName: new Map(),
        sourceMapTransformsByTargetPath: new Map(),
        externalDependencies: new Map(),
        ...bundle
    };
}

type AnalyzedDiscoveredResource = AnalyzedBundleResource & LinkedDiscoveredResource;
type AnalyzedResourceDetails = {
    readonly content?: string;
    readonly targetFilePath?: string;
    readonly analysis?: Partial<FileAnalysis>;
};
type DiscoveredResourceOverrides = AnalyzedResourceDetails & {
    readonly directDependencies?: ReadonlySet<string>;
    readonly moduleReferences?: BundleResource['moduleReferences'];
    readonly isExplicitlyIncluded?: false;
    readonly isSubstituted?: boolean;
};
type CopiedResourceOverrides = AnalyzedResourceDetails & {
    readonly directDependencies?: never;
    readonly moduleReferences?: never;
    readonly isExplicitlyIncluded: true;
    readonly isSubstituted?: never;
};
export type AnalyzedBundleResourceOverrides = CopiedResourceOverrides | DiscoveredResourceOverrides;

export function analyzedBundleResource(
    inputFilePath: string,
    overrides?: DiscoveredResourceOverrides
): AnalyzedDiscoveredResource;
export function analyzedBundleResource(
    inputFilePath: string,
    overrides: AnalyzedBundleResourceOverrides
): AnalyzedBundleResource;
export function analyzedBundleResource(
    inputFilePath: string,
    overrides: AnalyzedBundleResourceOverrides = {}
): AnalyzedBundleResource {
    const { analysis: analysisOverrides, isSubstituted = false, moduleReferences, ...resourceOverrides } = overrides;
    const base = bundleResource(inputFilePath, {
        ...resourceOverrides,
        ...moduleReferences === undefined ? {} : { moduleReferences: [] }
    });
    const analysis = {
        survivingBindings: new Set<string>(),
        sideEffectStatements: [],
        sideEffectImports: new Set<string>(),
        ...analysisOverrides
    };
    if (base.isExplicitlyIncluded) {
        return { ...base, isSubstituted: false, analysis };
    }
    return {
        ...base,
        moduleReferences: moduleReferences ?? base.moduleReferences,
        isSubstituted,
        analysis
    };
}

type AnalyzedBundleOverrides = Except<Partial<AnalyzedBundle>, 'contents'> & RootLayoutOverrides & {
    readonly contents?: readonly AnalyzedBundleResource[];
};

export function analyzedBundle(overrides: AnalyzedBundleOverrides = {}): AnalyzedBundle {
    const { contents, ...rest } = overrides;
    return {
        ...linkedBundle(rest),
        contents: contents ?? [],
        sideEffectsField: rest.sideEffectsField
    };
}

export type VersionedBundleOverrides =
    Except<Partial<VersionedBundle>, 'mainFile' | 'typesMainFile'> &
    RootLayoutOverrides &
    {
        readonly mainFile?: Partial<TransferableFileDescription>;
        readonly typesMainFile?: Partial<TransferableFileDescription>;
    };

export function versionedBundle(overrides: VersionedBundleOverrides = {}): VersionedBundle {
    const { mainFile, typesMainFile, roots = createDefaultRoots(), surface = createDefaultSurface(roots), ...rest } =
        overrides;
    return {
        name: '',
        version: '',
        contents: [],
        rootLayout: bindPackageRootLayout({ name: rest.name ?? '', roots, surface }),
        dependencies: {},
        peerDependencies: {},
        additionalAttributes: {},
        exportsField: {
            '.': { import: './index.js', types: './index.d.ts' }
        },
        packageType: 'module',
        sideEffectsField: undefined,
        mainFile: transferableFileDescriptionFactory.build(mainFile),
        ...typesMainFile === undefined
            ? {}
            : { typesMainFile: transferableFileDescriptionFactory.build(typesMainFile) },
        ...rest
    };
}

export function standardVersionedBundle(overrides: VersionedBundleOverrides = {}): VersionedBundle {
    return versionedBundle({
        name: 'package-a',
        version: '1.2.3',
        mainFile: {
            inputFilePath: '/source/index.js',
            targetFilePath: 'index.js'
        },
        typesMainFile: {
            inputFilePath: '/source/index.d.ts',
            targetFilePath: 'index.d.ts'
        },
        ...overrides
    });
}

type VersionedBundleWithManifestOverrides = VersionedBundleOverrides & {
    readonly manifestFile?: Partial<GeneratedManifestFile>;
    readonly packageManifest?: Partial<BundlePackageManifestFixture>;
};

export function versionedBundleWithManifest(
    overrides: VersionedBundleWithManifestOverrides = {}
): VersionedBundleWithManifest {
    const { manifestFile, packageManifest, ...rest } = overrides;
    return {
        ...versionedBundle(rest),
        manifestFile: manifestFileFactory.build(manifestFile),
        packageManifest: { ...bundlePackageManifestFactory.build(), ...packageManifest }
    };
}
