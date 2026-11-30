import { expect, test } from 'tstyche';
import type { Except } from 'type-fest';
import type { DependencyGraph } from '../dependency-scanner/dependency-graph.ts';
import type { ResourceGraph, ResourceModuleReference } from '../linker/resource-graph.ts';
import type { SubstitutedResourceGraph } from '../linker/substituted-resource-graph.ts';
import type { LoadBundleRoots, RootRequests } from './bundle-resource-lookup.ts';
import type { BundleFileLocations, ResolvedBundleFile } from './content.ts';
import type { ResolvedContent } from './resolved-bundle.ts';
import type { ResourceResolver, ResourceResolverDependencies } from './resource-resolver.ts';

type ResourceGraphNodeData = Parameters<Parameters<ResourceGraph['traverse']>[0]>[0]['data'];
type ScannedReference = ResolvedContent['moduleReferences'][number];
type LinkedArtifactReference = ReturnType<
    SubstitutedResourceGraph['flatten']
>['contents'][number]['moduleReferences'][number];
type GeneratedManifest = Extract<ResolvedContent, { readonly isGeneratedManifest: true; }>;

test('a generated manifest is a virtual, non-executable package.json', function () {
    type ManifestReference = Extract<ScannedReference, { readonly type: 'generated-manifest'; }>;
    expect<ManifestReference['targetFilePath']>().type.toBe<'package.json'>();
    expect<GeneratedManifest['fileDescription']['targetFilePath']>().type.toBe<'package.json'>();
    expect<GeneratedManifest['fileDescription']['isExecutable']>().type.toBe<false>();
    expect<GeneratedManifest['isExplicitlyIncluded']>().type.toBe<false>();
    expect<GeneratedManifest>().type.not.toBeAssignableFrom<
        Except<GeneratedManifest, 'project'> & { readonly project: undefined; }
    >();
    expect<GeneratedManifest['moduleReferences']>().type.toBe<readonly []>();
    expect<GeneratedManifest['directDependencies']>().type.toBe<ReadonlySet<never>>();
});

test('generated scan entries cannot be resolved as physical file locations', function () {
    type Entry = ReturnType<DependencyGraph['flatten']>['entryFile'];
    type GeneratedEntry = Extract<Entry, { readonly isGeneratedManifest: true; }>;
    expect<Parameters<BundleFileLocations['targetFor']>[0]>().type.not.toBeAssignableFrom<GeneratedEntry>();
});

test('explicitly copied files have no scanned dependencies or project', function () {
    type AdditionalFile = Extract<ResolvedBundleFile, { readonly isExplicitlyIncluded: true; }>;

    expect<AdditionalFile['directDependencies']>().type.toBe<ReadonlySet<never>>();
    expect<AdditionalFile['moduleReferences']>().type.toBe<readonly []>();
    expect<AdditionalFile>().type.not.toBeAssignableFrom<
        Except<AdditionalFile, 'project'> & { readonly project: undefined; }
    >();
    type ResolvedAdditionalFile = Extract<ResolvedContent, { readonly isExplicitlyIncluded: true; }>;
    expect<ResolvedAdditionalFile['directDependencies']>().type.toBe<AdditionalFile['directDependencies']>();
    expect<ResolvedAdditionalFile['moduleReferences']>().type.toBe<AdditionalFile['moduleReferences']>();
    expect<ResolvedAdditionalFile['project']>().type.toBe<AdditionalFile['project']>();
});

test('explicitly copied resources stay unsubstituted graph leaves', function () {
    type AdditionalNode = Extract<ResourceGraphNodeData, { readonly isExplicitlyIncluded: true; }>;
    expect<AdditionalNode>().type.not.toBeAssignableFrom<
        Except<AdditionalNode, 'externalDependencies'> & { readonly externalDependencies: readonly []; }
    >();
    type LinkedFile = ReturnType<SubstitutedResourceGraph['flatten']>['contents'][number];
    type LinkedAdditional = Extract<LinkedFile, { readonly isExplicitlyIncluded: true; }>;
    expect<LinkedAdditional['isSubstituted']>().type.toBe<false>();
    expect<LinkedAdditional['directDependencies']>().type.toBe<ReadonlySet<never>>();
});

test('leaf insertion does not accept discovered resource metadata', function () {
    type LeafInput = Parameters<SubstitutedResourceGraph['addLeaf']>[1];
    expect<keyof LeafInput>().type.not.toBeAssignableFrom<'bundleDependencies'>();
    expect<keyof LeafInput>().type.not.toBeAssignableFrom<'sourceMapTransformsByTargetPath'>();
    type AddLeaf = SubstitutedResourceGraph['addLeaf'];
    expect<AddLeaf>().type.toBe<(...parameters: Parameters<AddLeaf>) => void>();
    expect<Parameters<SubstitutedResourceGraph['add']>[1]['isExplicitlyIncluded']>().type.toBe<false>();
});

test('local references in the resource graph carry a replacement source path', function () {
    type LocalReference = Extract<ScannedReference, { readonly type: 'local-code'; }>;
    type BoundReference = Extract<ResourceModuleReference, { readonly replacementSourcePath: string; }>;
    expect<ResourceModuleReference>().type.not.toBeAssignableFrom<LocalReference>();
    expect<ResourceModuleReference>().type.toBeAssignableFrom<{
        readonly artifactReference: LocalReference;
        readonly replacementSourcePath: string;
    }>();
    expect<BoundReference['replacementSourcePath']>().type.toBe<string>();
    expect<keyof ResourceGraph>().type.toBe<'traverse'>();
});

test('linked code references cannot enter the resolver or resource graph', function () {
    type LinkedReference = Extract<LinkedArtifactReference, { readonly type: 'linked-code'; }>;

    expect<ResolvedBundleFile['moduleReferences'][number]>().type.not.toBeAssignableFrom<LinkedReference>();
    expect<ResolvedContent['moduleReferences'][number]>().type.not.toBeAssignableFrom<LinkedReference>();
    expect<ResourceModuleReference>().type.not.toBeAssignableFrom<LinkedReference>();
});

test('the file manager provides file content and mode without deciding bundle paths', function () {
    type Reads = ResourceResolverDependencies['fileManager'];
    expect<keyof Reads>().type.toBe<'checkReadability' | 'isExecutable' | 'readFile'>();
    expect<Awaited<ReturnType<Reads['readFile']>>>().type.toBe<string>();
    expect<Awaited<ReturnType<Reads['isExecutable']>>>().type.toBe<boolean>();
});

test('the resolver only requires scanning a non-empty group of entry files', function () {
    type Scanner = ResourceResolverDependencies['dependencyScanner'];
    expect<keyof Scanner>().type.toBe<'scanEntries'>();
    expect<Parameters<Scanner['scanEntries']>[0]>().type.not.toBeAssignableFrom<readonly []>();
});

test('the resolver requires the package surface selected at input preparation', function () {
    type ResolveOptions = Parameters<ResourceResolver['resolve']>[0];
    expect<ResolveOptions>().type.not.toBeAssignableFrom<Except<ResolveOptions, 'surface'>>();
});

test('root assembly consumes a required local entry rather than a configured path', function () {
    type Entry = ReturnType<DependencyGraph['flatten']>['entryFile'];
    type LoadFile = Parameters<LoadBundleRoots>[0];

    expect<Entry>().type.not.toBeAssignableFrom<undefined>();
    expect<RootRequests<string, Entry>['javaScript']>().type.not.toBeAssignableFrom<
        (filePath: string) => Promise<Entry>
    >();
    expect<Parameters<LoadFile>[0]>().type.toBe<Entry>();
    expect<Parameters<LoadFile>[0]>().type.not.toBeAssignableFrom<string>();
});

test('linking retains the generated manifest path and content constraints', function () {
    type ManifestNode = Extract<ResourceGraphNodeData, { readonly isGeneratedManifest: true; }>;
    type LinkedContent = ReturnType<SubstitutedResourceGraph['flatten']>['contents'][number];
    type LinkedManifest = Extract<LinkedContent, { readonly isGeneratedManifest: true; }>;

    expect<LinkedManifest['fileDescription']>().type.toBe<GeneratedManifest['fileDescription']>();
    expect<LinkedManifest['moduleReferences']>().type.toBe<readonly []>();
    expect<LinkedManifest['isSubstituted']>().type.toBe<false>();
    expect<ManifestNode['fileDescription']>().type.toBe<GeneratedManifest['fileDescription']>();
    expect<ManifestNode['moduleReferences']>().type.toBe<readonly []>();
    expect<ManifestNode>().type.not.toBeAssignableFrom<
        Except<ManifestNode, 'project'> & { readonly project: undefined; }
    >();
});
