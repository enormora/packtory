import { expect, test } from 'tstyche';
import type { ExternalModuleReference, LocalModuleSpecifier } from './artifact-module-reference.ts';
import {
    mergeDependencyFiles,
    type DependencyEndpoint,
    type DependencyFiles,
    type DependencyGraph,
    type DependencyReferencePath,
    type LocalFile
} from './dependency-graph.ts';
import type { DependencyScanner } from './scanner.ts';
import type { ModuleReference, moduleReferenceKind } from './source-file-references.ts';

type GeneratedLocalFile = Extract<LocalFile, { readonly isGeneratedManifest: true; }>;
type LocalAsset = Extract<ModuleReference, { readonly kind: typeof moduleReferenceKind.localAsset; }>;
declare const scanner: DependencyScanner;

test('generated manifests are graph leaves with no scanned references', function () {
    expect<GeneratedLocalFile['project']>().type.toBe<undefined>();
    expect<GeneratedLocalFile['moduleReferences']>().type.toBe<readonly []>();
    expect<GeneratedLocalFile['directDependencies']>().type.toBe<ReadonlySet<never>>();
    expect<GeneratedLocalFile['targetFilePath']>().type.toBe<'package.json'>();
    expect<Parameters<DependencyReferencePath>[0]>().type.not.toBeAssignableFrom<GeneratedLocalFile>();
    expect<DependencyGraph['addGeneratedManifest']>().type.toBe<(filePath: string) => DependencyEndpoint>();
});

test('local asset references carry a JSON or WebAssembly path', function () {
    expect<LocalAsset['filePath']>().type.toBeAssignableFrom<'data.json' | 'module.wasm'>();
    expect<LocalAsset['filePath']>().type.not.toBeAssignableFrom<'module.ts'>();
});

test('scanned nodes register references through the graph', function () {
    type AddDependency = DependencyGraph['addDependency'];
    type FileData = Parameters<AddDependency>[1];
    type AddedDependency = ReturnType<AddDependency>;

    expect<keyof FileData>().type.not.toBeAssignableFrom<'externalDependencies' | 'moduleReferences'>();
    expect<Parameters<AddedDependency['addExternalModuleReference']>>().type.toBe<[ExternalModuleReference]>();
    expect<Parameters<AddedDependency['addLocalModuleReference']>>().type.toBe<
        [LocalModuleSpecifier, DependencyEndpoint]
    >();
    type LocalReference = LocalFile['moduleReferences'][number];
    expect<LocalReference>().type.not.toBeAssignableFrom<ModuleReference>();
    expect<LocalReference['type']>().type.not.toBeAssignableFrom<'linked-code'>();
});

test('dependency edges require registered destinations', function () {
    type AddLocalReference = ReturnType<DependencyGraph['addDependency']>['addLocalModuleReference'];
    type Destination = Parameters<AddLocalReference>[1];

    expect<Destination>().type.toBe<DependencyEndpoint>();
    expect<Destination>().type.not.toBeAssignableFrom<string>();
    expect<Destination>().type.not.toBeAssignableFrom<{ readonly filePath: 'dependency.js'; }>();
});

test('scans and merges require at least one input', function () {
    type Merge = (first: DependencyFiles, remaining: Iterable<DependencyFiles>) => DependencyFiles;

    expect<Parameters<DependencyScanner['scanEntries']>[0]>().type.not.toBeAssignableFrom<readonly []>();
    expect(mergeDependencyFiles).type.toBe<Merge>();
});

test('a completed scan accepts only its declared entries when flattening results', function () {
    type Entry = 'cli.js' | 'entry.js';
    type Entries = readonly [Entry, ...(readonly Entry[])];
    type Graph = { readonly flatten: DependencyGraph<Entry>['flatten']; };
    const optionsPosition = 2;
    type Scan = (
        entries: Entries,
        folder: string,
        options: Parameters<DependencyScanner['scanEntries']>[typeof optionsPosition],
        referencePathFor: DependencyReferencePath
    ) => Promise<Graph>;

    expect(scanner.scanEntries<Entry>).type.toBe<Scan>();
});
