import path from 'node:path';
import type { FileSystemHost } from 'ts-morph';
import { packageManifestAbsolutePathIn } from '../common/package-layout.ts';
import type { MainPackageManifest } from '../configuration/package-manifest.ts';

const packageManifestIndentationSpaces = 2;

function serializeMainPackageManifest(mainPackageManifest: MainPackageManifest): string {
    return JSON.stringify(mainPackageManifest, null, packageManifestIndentationSpaces);
}

export function createVirtualPackageManifestHost(
    fileSystemHost: FileSystemHost,
    folder: string,
    mainPackageManifest: MainPackageManifest
): FileSystemHost {
    const packageManifestPath = packageManifestAbsolutePathIn(folder);
    const serializedPackageManifest = serializeMainPackageManifest(mainPackageManifest);
    const virtualFileSystemHost: FileSystemHost = {
        ...fileSystemHost,
        async fileExists(filePath: string): Promise<boolean> {
            if (path.resolve(filePath) === packageManifestPath) {
                return true;
            }

            return fileSystemHost.fileExists(filePath);
        },
        fileExistsSync(filePath: string): boolean {
            if (path.resolve(filePath) === packageManifestPath) {
                return true;
            }

            // eslint-disable-next-line node/no-sync -- the ts-morph host interface requires this synchronous method
            return fileSystemHost.fileExistsSync(filePath);
        },
        async readFile(filePath: string, encoding?: string): Promise<string> {
            if (path.resolve(filePath) === packageManifestPath) {
                return serializedPackageManifest;
            }

            return fileSystemHost.readFile(filePath, encoding);
        },
        readFileSync(filePath: string): string {
            if (path.resolve(filePath) === packageManifestPath) {
                return serializedPackageManifest;
            }

            // eslint-disable-next-line node/no-sync -- the ts-morph host interface requires this synchronous method
            return fileSystemHost.readFileSync(filePath);
        }
    };
    Object.setPrototypeOf(virtualFileSystemHost, fileSystemHost);
    return virtualFileSystemHost;
}
