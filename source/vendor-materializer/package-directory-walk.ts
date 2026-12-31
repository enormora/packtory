import path from 'node:path';
import { Result } from 'true-myth/result';
import { installedDependenciesFolderName } from '../common/package-layout.ts';
import type { DirectoryEntry, FileManager } from '../file-manager/file-manager.ts';
import type { VendorEntry } from './vendor-entry.ts';
import {
    vendorMaterializerFailureType,
    type SymlinkTargetOutsidePackageFailure
} from './vendor-materializer-failure.ts';

export type FileWalkerDependencies = {
    readonly getRealPath: FileManager['getRealPath'];
    readonly isExecutable: FileManager['isExecutable'];
    readonly listDirectoryEntries: FileManager['listDirectoryEntries'];
};

export type VendorEntryCollection = {
    readonly push: (...entries: readonly VendorEntry[]) => unknown;
    readonly [Symbol.iterator]: () => IterableIterator<VendorEntry>;
};

type PackageDirectoryWalk = {
    readonly rootDirectory: string;
    readonly packageName: string;
    readonly targetDirectory: string;
};

type PackageDirectoryState = {
    readonly packageDirectory: PackageDirectoryWalk;
    readonly collected: VendorEntryCollection;
};

async function collectPackageFileEntry(
    walker: FileWalkerDependencies,
    state: PackageDirectoryState,
    relativeEntryPath: string
): Promise<void> {
    const sourceAbsolutePath = path.join(state.packageDirectory.rootDirectory, relativeEntryPath);
    const targetRelativePath = path.posix.join(
        state.packageDirectory.targetDirectory,
        relativeEntryPath.split(path.sep).join('/')
    );
    state.collected.push({
        sourceAbsolutePath,
        sourcePackageRootPath: state.packageDirectory.rootDirectory,
        targetRelativePath,
        isExecutable: await walker.isExecutable(sourceAbsolutePath)
    });
}

async function getResolvedTargetPath(
    walker: FileWalkerDependencies,
    absoluteEntryPath: string
): Promise<Result<string, string>> {
    try {
        return Result.ok(await walker.getRealPath(absoluteEntryPath));
    } catch {
        return Result.err(absoluteEntryPath);
    }
}

function isPathInsideRoot(rootDirectory: string, candidatePath: string): boolean {
    const normalizedRoot = path.resolve(rootDirectory);
    const normalizedCandidate = path.resolve(candidatePath);
    return normalizedCandidate === normalizedRoot || normalizedCandidate.startsWith(`${normalizedRoot}${path.sep}`);
}

async function checkSymlinkInsidePackage(
    walker: FileWalkerDependencies,
    rootDirectory: string,
    packageName: string,
    relativeEntryPath: string
): Promise<Result<undefined, SymlinkTargetOutsidePackageFailure>> {
    const absoluteEntryPath = path.join(rootDirectory, relativeEntryPath);
    const normalizedEntryRelativePath = relativeEntryPath.split(path.sep).join('/');
    const resolvedTarget = await getResolvedTargetPath(walker, absoluteEntryPath);
    const resolvedTargetPath = resolvedTarget.isOk ? resolvedTarget.value : resolvedTarget.error;
    if (resolvedTarget.isErr || !isPathInsideRoot(rootDirectory, resolvedTargetPath)) {
        return Result.err({
            type: vendorMaterializerFailureType.symlinkTargetOutsidePackage,
            packageName,
            entryRelativePath: normalizedEntryRelativePath,
            resolvedTargetPath
        });
    }

    return Result.ok(undefined);
}

async function validateDirectoryEntry(
    walker: FileWalkerDependencies,
    packageDirectory: PackageDirectoryWalk,
    relativeEntryPath: string,
    entry: Extract<DirectoryEntry, { readonly isDirectory: false; }>
): Promise<Result<undefined, SymlinkTargetOutsidePackageFailure>> {
    if (!entry.isSymbolicLink) {
        return Result.ok(undefined);
    }

    return checkSymlinkInsidePackage(
        walker,
        packageDirectory.rootDirectory,
        packageDirectory.packageName,
        relativeEntryPath
    );
}

export const walkPackageDirectory = async function (
    walker: FileWalkerDependencies,
    state: PackageDirectoryState,
    relativeDirectory: string
): Promise<Result<undefined, SymlinkTargetOutsidePackageFailure>> {
    const absoluteDirectory = path.join(state.packageDirectory.rootDirectory, relativeDirectory);
    const entries = await walker.listDirectoryEntries(absoluteDirectory);

    const collectDirectoryEntry = async function (
        entry: DirectoryEntry
    ): Promise<Result<undefined, SymlinkTargetOutsidePackageFailure>> {
        if (entry.name === installedDependenciesFolderName) {
            return Result.ok(undefined);
        }

        const relativeEntryPath = path.join(relativeDirectory, entry.name);
        if (entry.isDirectory) {
            return walkPackageDirectory(walker, state, relativeEntryPath);
        }

        const symlinkCheck = await validateDirectoryEntry(
            walker,
            state.packageDirectory,
            relativeEntryPath,
            entry
        );
        if (symlinkCheck.isErr) {
            return symlinkCheck;
        }

        await collectPackageFileEntry(walker, state, relativeEntryPath);
        return Result.ok(undefined);
    };

    for (const entry of entries) {
        const result = await collectDirectoryEntry(entry);
        if (result.isErr) {
            return result;
        }
    }

    return Result.ok(undefined);
};
