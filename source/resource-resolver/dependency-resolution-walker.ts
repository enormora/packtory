import { hasAtLeast, identity, map } from 'remeda';
import type { PackageRoot } from '../common/package-root.ts';
import {
    mergeDependencyFiles,
    type DependencyFiles,
    type DependencyReferencePath,
    type LocalFile
} from '../dependency-scanner/dependency-graph.ts';
import type { DependencyScanner } from '../dependency-scanner/scanner.ts';
import { requestBundleRoots, type LoadBundleRoots } from './bundle-resource-lookup.ts';
import type { BundleFileLocations } from './content.ts';
import type { ResourceResolveOptions } from './resource-resolve-options.ts';

type EntryScanner = Pick<DependencyScanner, 'scanEntries'>;
type PendingRoot = Readonly<PromiseWithResolvers<LocalFile>>;
type RequestedRoot = Pick<PendingRoot, 'promise'>;
type ScheduledRoot = readonly [filePath: string, entry: PendingRoot];
type RootEntries<TResolveDeclarations extends boolean> = {
    readonly entries: ReadonlyMap<string, PendingRoot>;
    readonly resolveDeclarationFiles: TResolveDeclarations;
    readonly request: (filePath: string) => RequestedRoot;
};
type RootDependencies = DependencyFiles & { readonly loadRoots: LoadBundleRoots; };
type RootScanSettings = Pick<ResourceResolveOptions, 'includeSourceMapFiles' | 'mainPackageManifest'>;
export type RootScanRequest = Pick<ResourceResolveOptions, 'roots'> & RootScanSettings;
type RootScanOptions = RootScanSettings & {
    readonly sourcesFolder: string;
    readonly referencePathFor: DependencyReferencePath;
};

function planRootEntries<TResolveDeclarations extends boolean>(
    resolveDeclarationFiles: TResolveDeclarations
): RootEntries<TResolveDeclarations> {
    const entries = new Map<string, PendingRoot>();
    return {
        entries,
        resolveDeclarationFiles,
        request(filePath) {
            const existing = entries.get(filePath);
            if (existing !== undefined) {
                return existing;
            }
            const pending = Promise.withResolvers<LocalFile>();
            entries.set(filePath, pending);
            return pending;
        }
    };
}

async function scanRootFiles(
    scanner: EntryScanner,
    options: RootScanOptions,
    group: RootEntries<boolean>
): Promise<readonly [] | readonly [DependencyFiles]> {
    const entries = Array.from(group.entries);
    if (!hasAtLeast(entries, 1)) {
        return [];
    }
    const graph = await scanner.scanEntries(
        map(entries, function ([ filePath ]) {
            return filePath;
        }),
        options.sourcesFolder,
        {
            includeSourceMapFiles: options.includeSourceMapFiles,
            resolveDeclarationFiles: group.resolveDeclarationFiles,
            mainPackageManifest: options.mainPackageManifest
        },
        options.referencePathFor
    );
    function collectEntry([ filePath, entry ]: ScheduledRoot): DependencyFiles {
        const dependencies = graph.flatten(filePath);
        entry.resolve(dependencies.entryFile);
        return dependencies;
    }
    const [ first, ...rest ] = entries;
    return [ mergeDependencyFiles(collectEntry(first), rest.values().map(collectEntry)) ];
}

type RootScans = {
    readonly jsonFiles: DependencyFiles;
    readonly runtime: RootEntries<false>;
    readonly declarations: RootEntries<true>;
    readonly resolveRoots: () => Promise<Readonly<Record<string, PackageRoot<LocalFile>>>>;
};

function prepareRoots(
    roots: ResourceResolveOptions['roots'],
    promotedDeclarationEntryFiles: readonly string[],
    referencePathFor: DependencyReferencePath
): RootScans {
    const runtime = planRootEntries(false);
    const declarations = planRootEntries(true);
    const localFiles: LocalFile[] = [];
    const plannedRoots = requestBundleRoots<string, RequestedRoot>(roots, {
        javaScript: runtime.request,
        declaration: declarations.request,
        json(filePath) {
            const file = {
                filePath,
                targetFilePath: referencePathFor({ filePath }),
                directDependencies: new Set<string>(),
                moduleReferences: []
            };
            localFiles.push(file);
            return { promise: Promise.resolve(file) };
        }
    });
    for (const filePath of promotedDeclarationEntryFiles) {
        declarations.request(filePath);
    }
    return {
        runtime,
        declarations,
        jsonFiles: { externalDependencies: new Map(), localFiles },
        async resolveRoots() {
            return plannedRoots(async function (entry) {
                return entry.promise;
            });
        }
    };
}

export async function resolveDependenciesForAllRoots(
    scanner: EntryScanner,
    options: RootScanRequest,
    promotedDeclarationEntryFiles: readonly string[],
    locations: BundleFileLocations
): Promise<RootDependencies> {
    const plan = prepareRoots(options.roots, promotedDeclarationEntryFiles, locations.targetFor);
    const scanOptions: RootScanOptions = {
        sourcesFolder: locations.sourcesFolder,
        includeSourceMapFiles: options.includeSourceMapFiles,
        mainPackageManifest: options.mainPackageManifest,
        referencePathFor: locations.targetFor
    };
    const runtimeFiles = await scanRootFiles(scanner, scanOptions, plan.runtime);
    const declarationFiles = await scanRootFiles(scanner, scanOptions, plan.declarations);
    const roots = await plan.resolveRoots();
    const keepRoot = identity();
    return {
        ...mergeDependencyFiles(plan.jsonFiles, [ ...runtimeFiles, ...declarationFiles ]),
        loadRoots: requestBundleRoots<LocalFile, LocalFile>(
            roots,
            { javaScript: keepRoot, declaration: keepRoot, json: keepRoot }
        )
    };
}
