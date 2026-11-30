import type { DependencyScanner } from '../dependency-scanner/scanner.ts';
import type { LocalFile } from '../dependency-scanner/dependency-graph.ts';
import type { FileManager } from '../file-manager/file-manager.ts';
import type { TransferableFileDescription } from '../file-manager/file-description.ts';
import type { DeclarationCompanionCandidates, DeclarationPromotions } from '../common/declaration-companion-paths.ts';
import { bindPackageRootLayout } from '../package-surface/manifest-surface.ts';
import {
    combineAllBundleFiles,
    createBundleFileLocations,
    type ResolvedBundleFile
} from './content.ts';
import { resolveDependenciesForAllRoots } from './dependency-resolution-walker.ts';
import { rootHasDeclarationFile, type ResolvedBundle, type ResolvedContent } from './resolved-bundle.ts';
import type { ResourceResolveOptions } from './resource-resolve-options.ts';

export type ResourceResolverDependencies = {
    readonly dependencyScanner: Pick<DependencyScanner, 'scanEntries'>;
    readonly fileManager: Pick<FileManager, 'checkReadability' | 'isExecutable' | 'readFile'>;
};

export type ResourceResolver = {
    resolve: (options: ResourceResolveOptions) => Promise<ResolvedBundle>;
    resolveWithPromotedDeclarations: (
        options: ResourceResolveOptions,
        promotedDeclarationEntryFiles: readonly string[]
    ) => Promise<ResolvedBundle>;
    resolveWithPromotedDeclarationCompanions: (
        options: ResourceResolveOptions,
        promotions: DeclarationPromotions
    ) => Promise<ResolvedBundle>;
};

const packageManifestIndentationSpaces = 4;

function serializeVirtualManifest(mainPackageManifest: ResourceResolveOptions['mainPackageManifest']): string {
    return `${JSON.stringify(mainPackageManifest, null, packageManifestIndentationSpaces)}\n`;
}

function hasDeclarationRoots(options: ResourceResolveOptions): boolean {
    return Object.values(options.roots).some(rootHasDeclarationFile);
}

async function findReadableDeclarationCompanion(
    fileManager: Pick<FileManager, 'checkReadability'>,
    candidates: DeclarationCompanionCandidates
): Promise<string | undefined> {
    for (const candidate of candidates) {
        const readability = await fileManager.checkReadability(candidate);
        if (readability.isReadable) {
            return candidate;
        }
    }
    return undefined;
}

async function findReadableDeclarationCompanions(
    fileManager: Pick<FileManager, 'checkReadability'>,
    promotions: DeclarationPromotions
): Promise<readonly string[]> {
    const companions: string[] = [];
    for (const candidates of promotions) {
        const companion = await findReadableDeclarationCompanion(fileManager, candidates);
        if (companion !== undefined) {
            companions.push(companion);
        }
    }
    return companions;
}

type LoadPhysicalFile = (inputFilePath: string, targetFilePath: string) => Promise<TransferableFileDescription>;
type ManifestFileDescription = Extract<ResolvedContent, { readonly isGeneratedManifest: true; }>['fileDescription'];

function describeGeneratedManifest(
    inputFilePath: string,
    targetFilePath: ManifestFileDescription['targetFilePath'],
    mainPackageManifest: ResourceResolveOptions['mainPackageManifest']
): ManifestFileDescription {
    return {
        content: serializeVirtualManifest(mainPackageManifest),
        isExecutable: false,
        inputFilePath,
        targetFilePath
    };
}

async function resolveBundleContent(
    loadPhysicalFile: LoadPhysicalFile,
    bundleFile: ResolvedBundleFile,
    mainPackageManifest: ResourceResolveOptions['mainPackageManifest']
): Promise<ResolvedContent> {
    if (bundleFile.isGeneratedManifest) {
        return {
            fileDescription: describeGeneratedManifest(
                bundleFile.inputFilePath,
                bundleFile.targetFilePath,
                mainPackageManifest
            ),
            directDependencies: bundleFile.directDependencies,
            moduleReferences: bundleFile.moduleReferences,
            isExplicitlyIncluded: false,
            isGeneratedManifest: true
        };
    }
    const { inputFilePath, targetFilePath, ...metadata } = bundleFile;
    return {
        fileDescription: await loadPhysicalFile(inputFilePath, targetFilePath),
        ...metadata
    };
}

type RootFileLoader = {
    readonly loadRoot: (entry: LocalFile) => Promise<TransferableFileDescription>;
    readonly loadPhysicalFile: LoadPhysicalFile;
};

function createRootFileLoader(
    readPhysicalFile: LoadPhysicalFile,
    mainPackageManifest: ResourceResolveOptions['mainPackageManifest']
): RootFileLoader {
    const physicalRoots = new Map<string, {
        readonly targetFilePath: string;
        readonly file: Promise<TransferableFileDescription>;
    }>();
    return {
        async loadRoot(entry) {
            if (entry.isGeneratedManifest) {
                return describeGeneratedManifest(entry.filePath, entry.targetFilePath, mainPackageManifest);
            }
            const cached = physicalRoots.get(entry.filePath);
            if (cached !== undefined) {
                return cached.file;
            }
            const { targetFilePath } = entry;
            const file = readPhysicalFile(entry.filePath, targetFilePath);
            physicalRoots.set(entry.filePath, { targetFilePath, file });
            return file;
        },
        async loadPhysicalFile(inputFilePath, targetFilePath) {
            const cached = physicalRoots.get(inputFilePath);
            return cached?.targetFilePath === targetFilePath
                ? cached.file
                : readPhysicalFile(inputFilePath, targetFilePath);
        }
    };
}

export function createResourceResolver(dependencies: ResourceResolverDependencies): ResourceResolver {
    const { dependencyScanner, fileManager } = dependencies;

    async function readPhysicalFile(
        inputFilePath: string,
        targetFilePath: string
    ): Promise<TransferableFileDescription> {
        const isExecutable = await fileManager.isExecutable(inputFilePath);
        return { inputFilePath, targetFilePath, content: await fileManager.readFile(inputFilePath), isExecutable };
    }

    async function resolveWithPromotedDeclarations(
        options: ResourceResolveOptions,
        promotedDeclarationEntryFiles: readonly string[]
    ): Promise<ResolvedBundle> {
        const locations = createBundleFileLocations(options.sourcesFolder);
        const resolvedDependencies = await resolveDependenciesForAllRoots(
            dependencyScanner,
            options,
            promotedDeclarationEntryFiles,
            locations
        );

        const bundleFiles = combineAllBundleFiles(
            locations.sourcesFolder,
            resolvedDependencies.localFiles,
            options.additionalFiles
        );

        const loader = createRootFileLoader(readPhysicalFile, options.mainPackageManifest);
        const roots = resolvedDependencies.loadRoots(loader.loadRoot);
        const contents = Promise.all(bundleFiles.map(async function (bundleFile) {
            return resolveBundleContent(loader.loadPhysicalFile, bundleFile, options.mainPackageManifest);
        }));
        const [ resolvedContents, resolvedRoots ] = await Promise.all([ contents, roots ]);

        return {
            contents: resolvedContents,
            name: options.name,
            exportPackageManifest: options.exportPackageManifest,
            externalDependencies: resolvedDependencies.externalDependencies,
            rootLayout: bindPackageRootLayout({ name: options.name, roots: resolvedRoots, surface: options.surface })
        };
    }

    return {
        async resolve(options) {
            return await resolveWithPromotedDeclarations(options, []);
        },

        resolveWithPromotedDeclarations,

        async resolveWithPromotedDeclarationCompanions(options, promotions) {
            const promotedDeclarationEntryFiles = hasDeclarationRoots(options)
                ? await findReadableDeclarationCompanions(fileManager, promotions)
                : [];
            return await resolveWithPromotedDeclarations(options, promotedDeclarationEntryFiles);
        }
    };
}
