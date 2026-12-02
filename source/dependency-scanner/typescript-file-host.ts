import type { FileSystemHost } from 'ts-morph';
import type { MainPackageManifest } from '../configuration/package-manifest.ts';
import { isDeclarationFile, isTypesRootFolder } from './file-host-predicates.ts';
import { createNodeModulesManifestSynthesizingHost } from './node-modules-manifest-synthesizer.ts';
import { createVirtualPackageManifestHost } from './virtual-package-manifest-host.ts';

export type FileSystemAdaptersDependencies = {
    readonly fileSystemHost: FileSystemHost;
};

export type FileSystemAdapters = {
    readonly fileSystemHostWithoutFilter: FileSystemHost;
    readonly fileSystemHostFilteringDeclarationFiles: FileSystemHost;
    readonly withVirtualPackageManifest: (
        fileSystemHost: FileSystemHost,
        folder: string,
        mainPackageManifest: MainPackageManifest
    ) => FileSystemHost;
};

function createDeclarationFilteringHost(fileSystemHost: FileSystemHost): FileSystemHost {
    const filteringHost: FileSystemHost = {
        ...fileSystemHost,
        async fileExists(filePath: string): Promise<boolean> {
            if (isDeclarationFile(filePath)) {
                return false;
            }

            return fileSystemHost.fileExists(filePath);
        },
        fileExistsSync(filePath: string): boolean {
            if (isDeclarationFile(filePath)) {
                return false;
            }

            // eslint-disable-next-line node/no-sync -- the ts-morph host interface requires this synchronous method
            return fileSystemHost.fileExistsSync(filePath);
        },
        async directoryExists(directoryPath: string): Promise<boolean> {
            if (isTypesRootFolder(directoryPath)) {
                return false;
            }

            return fileSystemHost.directoryExists(directoryPath);
        },
        directoryExistsSync(directoryPath: string): boolean {
            if (isTypesRootFolder(directoryPath)) {
                return false;
            }

            // eslint-disable-next-line node/no-sync -- the ts-morph host interface requires this synchronous method
            return fileSystemHost.directoryExistsSync(directoryPath);
        }
    };
    Object.setPrototypeOf(filteringHost, fileSystemHost);
    return filteringHost;
}

export function createFileSystemAdapters(dependencies: FileSystemAdaptersDependencies): FileSystemAdapters {
    const { fileSystemHost } = dependencies;
    const synthesizingHost = createNodeModulesManifestSynthesizingHost(fileSystemHost);
    return {
        fileSystemHostWithoutFilter: synthesizingHost,
        fileSystemHostFilteringDeclarationFiles: createDeclarationFilteringHost(synthesizingHost),
        withVirtualPackageManifest: createVirtualPackageManifestHost
    };
}
