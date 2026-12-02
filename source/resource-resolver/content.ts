import path from 'node:path';
import type { Project } from 'ts-morph';
import { isCodeFile } from '../common/code-files.ts';
import { packageManifestFilePath } from '../common/package-layout.ts';
import type { AdditionalFileDescription } from '../configuration/additional-files.ts';
import type { DependencyReferencePath, LocalFile } from '../dependency-scanner/dependency-graph.ts';
import type { ScannedArtifactReference } from '../dependency-scanner/artifact-module-reference.ts';

function prependSourcesFolderIfNecessary(sourcesFolder: string, filePath: string): string {
    if (!path.isAbsolute(filePath)) {
        return path.join(sourcesFolder, filePath);
    }

    return filePath;
}

function rejectCodeFile(targetFilePath: string): void {
    if (isCodeFile(targetFilePath)) {
        const errorMessage = [
            `additionalFiles must not include code files; received "${targetFilePath}".`,
            'Code that should ship in the bundle must be reachable from a root so',
            'dependency, side-effect and dead-code analyses can run on it.',
            'If you intend to ship code as a static asset (e.g. a template),',
            'use a non-code extension like .txt.'
        ]
            .join(' ');
        throw new Error(errorMessage);
    }
}

function rejectGeneratedManifestTarget(targetFilePath: string): void {
    if (targetFilePath === packageManifestFilePath) {
        throw new Error(`additionalFiles must not target generated package manifest "${packageManifestFilePath}".`);
    }
}

function rejectAdditionalFileTarget(targetFilePath: string): void {
    rejectGeneratedManifestTarget(targetFilePath);
    rejectCodeFile(targetFilePath);
}

type BundleFilePaths = {
    readonly inputFilePath: string;
    readonly targetFilePath: string;
};

type BundleFileWithoutReferences = BundleFilePaths & {
    readonly directDependencies: ReadonlySet<never>;
    readonly moduleReferences: readonly [];
    readonly project?: never;
};

type GeneratedManifestBundleFile = BundleFileWithoutReferences & {
    readonly targetFilePath: typeof packageManifestFilePath;
    readonly isExplicitlyIncluded: false;
    readonly isGeneratedManifest: true;
};

type AdditionalBundleFile = BundleFileWithoutReferences & {
    readonly isExplicitlyIncluded: true;
    readonly isGeneratedManifest?: never;
};

type DiscoveredBundleFile = BundleFilePaths & {
    readonly directDependencies: ReadonlySet<string>;
    readonly moduleReferences: readonly ScannedArtifactReference[];
    readonly project?: Project | undefined;
    readonly isExplicitlyIncluded: false;
    readonly isGeneratedManifest?: never;
};

export type ResolvedBundleFile = AdditionalBundleFile | DiscoveredBundleFile | GeneratedManifestBundleFile;

function toSourceRelativeTargetPath(sourcesFolder: string, filePath: string): string {
    const targetFilePath = path.relative(sourcesFolder, filePath);
    if (
        targetFilePath === packageManifestFilePath ||
        targetFilePath.startsWith('..') ||
        path.isAbsolute(targetFilePath) ||
        targetFilePath.length === 0
    ) {
        throw new Error(`Local file "${filePath}" must resolve to a valid bundle target inside "${sourcesFolder}"`);
    }

    return targetFilePath;
}

export type BundleFileLocations = {
    readonly sourcesFolder: string;
    readonly targetFor: DependencyReferencePath;
};

export function createBundleFileLocations(sourcesFolder: string): BundleFileLocations {
    return {
        sourcesFolder,
        targetFor(file) {
            return toSourceRelativeTargetPath(sourcesFolder, file.filePath);
        }
    };
}

export function combineAllBundleFiles(
    sourcesFolder: string,
    localDependencies: readonly LocalFile[],
    additionalFiles: readonly (AdditionalFileDescription | string)[]
): readonly ResolvedBundleFile[] {
    const resolvedLocalFiles = localDependencies.map(function (localFile): ResolvedBundleFile {
        if (localFile.isGeneratedManifest) {
            return {
                inputFilePath: localFile.filePath,
                targetFilePath: localFile.targetFilePath,
                directDependencies: localFile.directDependencies,
                moduleReferences: localFile.moduleReferences,
                isExplicitlyIncluded: false,
                isGeneratedManifest: true
            };
        }
        return {
            inputFilePath: localFile.filePath,
            targetFilePath: localFile.targetFilePath,
            directDependencies: localFile.directDependencies,
            moduleReferences: localFile.moduleReferences,
            ...localFile.project === undefined ? {} : { project: localFile.project },
            isExplicitlyIncluded: false
        };
    });

    const additionalContents = additionalFiles.map(function (additionalFile): AdditionalBundleFile {
        if (typeof additionalFile === 'string') {
            rejectAdditionalFileTarget(additionalFile);
            const inputFilePath = path.join(sourcesFolder, additionalFile);
            const targetFilePath = additionalFile;
            return {
                inputFilePath,
                targetFilePath,
                directDependencies: new Set<never>(),
                moduleReferences: [],
                isExplicitlyIncluded: true
            };
        }

        if (path.isAbsolute(additionalFile.targetFilePath)) {
            throw new Error('The targetFilePath must be relative');
        }
        rejectAdditionalFileTarget(additionalFile.targetFilePath);

        return {
            inputFilePath: prependSourcesFolderIfNecessary(sourcesFolder, additionalFile.inputFilePath),
            targetFilePath: additionalFile.targetFilePath,
            directDependencies: new Set<never>(),
            moduleReferences: [],
            isExplicitlyIncluded: true
        };
    });

    return [ ...resolvedLocalFiles, ...additionalContents ];
}
