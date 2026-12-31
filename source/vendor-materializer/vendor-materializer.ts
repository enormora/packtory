import { Result } from 'true-myth/result';
import {
    resolveInstalledPackage,
    packageManifestPathIn
} from '../common/package-layout.ts';
import { createWorklist, type Worklist } from '../common/worklist.ts';
import type { VendorEntry } from './vendor-entry.ts';
import {
    findFirstInvalidDependencyName,
    parseManifestSummary,
    type ParsedManifestSummary
} from './vendor-package-manifest.ts';
import { createVendorDiscoverySession, type VendorDiscoveryFileManager } from './vendor-discovery-session.ts';
import { createVendorPackageLocations, type VendorPackageLocations } from './vendor-package-locations.ts';
import {
    walkPackageDirectory,
    type VendorEntryCollection
} from './package-directory-walk.ts';
import {
    vendorMaterializerFailureType,
    type SymlinkTargetOutsidePackageFailure,
    type InvalidDependencyNameFailure,
    type VendorMaterializerFailure
} from './vendor-materializer-failure.ts';

export type MaterializedExternals = {
    readonly entries: readonly VendorEntry[];
    readonly packageNames: readonly string[];
    readonly peerRequirements: ReadonlyMap<string, readonly string[]>;
};

export type VendorMaterializerDependencies = {
    readonly fileManager: VendorDiscoveryFileManager;
};

export type ExternalDependencySource = {
    readonly initialDependencyNames: readonly string[];
    readonly projectFolder: string;
};

type MaterializeExternalsOptions = {
    readonly dependencySources: readonly ExternalDependencySource[];
};

export type VendorMaterializationSession = {
    materializeExternals: (
        options: MaterializeExternalsOptions
    ) => Promise<Result<MaterializedExternals, VendorMaterializerFailure>>;
};

export type VendorMaterializer = VendorMaterializationSession & {
    readonly createSession: () => VendorMaterializationSession;
};
type DependencySource = {
    readonly fromFolder: string;
    readonly targetFolder: string;
    readonly sourcePackageName: string | undefined;
};

type QueueItem = DependencySource & {
    readonly name: string;
    readonly required: boolean;
};

type MaterializedPackageNames = {
    readonly add: (name: string) => unknown;
    readonly [Symbol.iterator]: () => IterableIterator<string>;
};
type PeerRequirementRegistry = {
    readonly get: (packageName: string) => readonly string[] | undefined;
    readonly set: (packageName: string, peerDependencyNames: readonly string[]) => unknown;
    readonly [Symbol.iterator]: () => IterableIterator<readonly [string, readonly string[]]>;
};

type Closure = {
    readonly packageNames: MaterializedPackageNames;
    readonly packageLocations: VendorPackageLocations;
    readonly entries: VendorEntryCollection;
    readonly pendingPackages: Worklist<QueueItem>;
    readonly peerRequirements: PeerRequirementRegistry;
};

function queueItem(
    name: string,
    source: DependencySource,
    required: boolean
): QueueItem {
    return { name, ...source, required };
}

function scheduleManifestDependencies(
    closure: Closure,
    source: DependencySource,
    summary: ParsedManifestSummary
): void {
    closure.pendingPackages.scheduleAll(summary.dependencies.map(function (dependencyName) {
        return queueItem(dependencyName, source, true);
    }));
    closure.pendingPackages.scheduleAll(summary.peers.map(function (dependencyName) {
        return queueItem(dependencyName, source, false);
    }));
}

function mergePeerRequirements(closure: Closure, name: string, peers: readonly string[]): void {
    const peerRequirements = Array.from(new Set([ ...closure.peerRequirements.get(name) ?? [], ...peers ]));
    closure.peerRequirements.set(name, peerRequirements);
}

export function createVendorMaterializer(dependencies: VendorMaterializerDependencies): VendorMaterializer {
    const { fileManager } = dependencies;

    async function collectVendorEntries(
        packageName: string,
        realPath: string,
        targetDirectory: string
    ): Promise<Result<readonly VendorEntry[], SymlinkTargetOutsidePackageFailure>> {
        const collected: VendorEntry[] = [];
        const walkResult = await walkPackageDirectory(
            fileManager,
            { packageDirectory: { rootDirectory: realPath, packageName, targetDirectory }, collected },
            ''
        );
        if (walkResult.isErr) {
            return Result.err(walkResult.error);
        }

        return Result.ok(Array.from(collected));
    }

    async function readManifestSummary(
        packageName: string,
        realPath: string
    ): Promise<Result<ParsedManifestSummary, InvalidDependencyNameFailure>> {
        const manifestPath = packageManifestPathIn(realPath);
        const content = await fileManager.readFile(manifestPath);
        return parseManifestSummary(content).mapErr(function (invalidDependencyName): InvalidDependencyNameFailure {
            return {
                type: vendorMaterializerFailureType.invalidDependencyName,
                sourcePackageName: packageName,
                invalidDependencyName
            };
        });
    }

    async function ingestResolvedPackage(
        closure: Closure,
        name: string,
        realPath: string,
        targetDirectory: string
    ): Promise<Result<undefined, VendorMaterializerFailure>> {
        const summaryResult = await readManifestSummary(name, realPath);
        if (summaryResult.isErr) {
            return Result.err(summaryResult.error);
        }

        scheduleManifestDependencies(closure, {
            fromFolder: realPath,
            targetFolder: targetDirectory,
            sourcePackageName: name
        }, summaryResult.value);
        mergePeerRequirements(closure, name, summaryResult.value.peers);
        const collectedResult = await collectVendorEntries(name, realPath, targetDirectory);
        if (collectedResult.isErr) {
            return Result.err(collectedResult.error);
        }

        closure.entries.push(...collectedResult.value);
        return Result.ok(undefined);
    }

    async function processPendingPackageItem(
        closure: Closure,
        item: QueueItem
    ): Promise<Result<undefined, VendorMaterializerFailure>> {
        const realPath = await resolveInstalledPackage(fileManager, item.name, item.fromFolder);
        if (realPath === undefined) {
            if (item.required) {
                return Result.err({
                    type: vendorMaterializerFailureType.dependencyNotFound,
                    sourcePackageName: item.sourcePackageName,
                    dependencyName: item.name
                });
            }
            return Result.ok(undefined);
        }

        const location = closure.packageLocations.locate({ ...item, realPath });
        if (location.alreadyCollected) {
            return Result.ok(undefined);
        }
        closure.packageNames.add(item.name);
        return ingestResolvedPackage(closure, item.name, realPath, location.directory);
    }

    async function drainPendingPackages(closure: Closure): Promise<Result<undefined, VendorMaterializerFailure>> {
        for (const item of closure.pendingPackages) {
            const processed = await processPendingPackageItem(closure, item);
            if (processed.isErr) {
                return processed;
            }
        }

        return Result.ok(undefined);
    }

    return {
        createSession() {
            const session = createVendorMaterializer({ fileManager: createVendorDiscoverySession(fileManager) });
            const inventories = new Map<string, Promise<Result<MaterializedExternals, VendorMaterializerFailure>>>();
            return {
                async materializeExternals(options) {
                    const key = JSON.stringify(options.dependencySources);
                    const result = inventories.get(key) ?? session.materializeExternals(options);
                    inventories.set(key, result);
                    return result;
                }
            };
        },
        async materializeExternals(options) {
            const dependencyNames = options.dependencySources.flatMap(function (source) {
                return source.initialDependencyNames;
            });
            const invalidInitialName = findFirstInvalidDependencyName(dependencyNames);
            if (invalidInitialName !== undefined) {
                return Result.err({
                    type: vendorMaterializerFailureType.invalidDependencyName,
                    sourcePackageName: undefined,
                    invalidDependencyName: invalidInitialName
                });
            }
            const entries: VendorEntry[] = [];
            const closure: Closure = {
                packageNames: new Set<string>(),
                packageLocations: createVendorPackageLocations(),
                entries,
                pendingPackages: createWorklist<QueueItem>(
                    options.dependencySources.flatMap(function (source) {
                        return source.initialDependencyNames.map(function (name) {
                            return queueItem(name, {
                                fromFolder: source.projectFolder,
                                targetFolder: '',
                                sourcePackageName: undefined
                            }, true);
                        });
                    })
                ),
                peerRequirements: new Map<string, readonly string[]>()
            };
            const drained = await drainPendingPackages(closure);
            if (drained.isErr) {
                return Result.err(drained.error);
            }
            return Result.ok({
                entries: Array.from(closure.entries),
                packageNames: Array.from(closure.packageNames),
                peerRequirements: new Map(closure.peerRequirements)
            });
        }
    };
}
