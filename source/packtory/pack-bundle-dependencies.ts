import { groupBy } from 'remeda';
import { bundledInstalledDependencyPath } from '../common/package-layout.ts';
import { collectPublicModuleUsage } from '../package-surface/public-module-usage.ts';
import type { FileDescription } from '../file-manager/file-description.ts';
import type { VersionManager } from '../version-manager/manager.ts';
import type { VersionedBundleWithManifest } from '../version-manager/versioned-bundle.ts';
import type { ExternalDependencySource } from '../vendor-materializer/vendor-materializer.ts';
import { resolvedPackagesByName, versionOptionsForResolvedPackage, type ResolvedPackage } from './resolved-package.ts';

export type PackVersionManager = Pick<VersionManager, 'addVersion'>;

export type PackWorkspace = {
    readonly packages: readonly ResolvedPackage[];
    readonly packagesByName: ReadonlyMap<string, ResolvedPackage>;
    readonly versionPackage: (target: ResolvedPackage) => VersionedBundleWithManifest;
};

export function createPackWorkspace(
    versionManager: PackVersionManager,
    packages: readonly ResolvedPackage[],
    version: string
): PackWorkspace {
    const publicModuleUsage = collectPublicModuleUsage(packages.map(function (entry) {
        return entry.analyzedBundle;
    }));
    return {
        packages,
        packagesByName: resolvedPackagesByName(packages),
        versionPackage(target) {
            return versionManager.addVersion({
                ...versionOptionsForResolvedPackage(target, version),
                substitutionPublicModuleSourcePaths: publicModuleUsage.get(target.resolveOptions.name)
            });
        }
    };
}

export type BundleDependencyClosure = {
    readonly extraFiles: readonly FileDescription[];
    readonly packageNames: ReadonlySet<string>;
    readonly peerRequirements: ReadonlyMap<string, readonly string[]>;
    readonly externalDependencySources: readonly ExternalDependencySource[];
};

function externalDependencySourcesFor(packages: readonly ResolvedPackage[]): readonly ExternalDependencySource[] {
    const packagesBySourcesFolder = groupBy(packages, function (resolvedPackage) {
        return resolvedPackage.resolveOptions.sourcesFolder;
    });
    return Object.entries(packagesBySourcesFolder).map(function ([ projectFolder, sourcePackages ]) {
        const dependencyNames = sourcePackages.flatMap(function (resolvedPackage) {
            return Array.from(resolvedPackage.analyzedBundle.externalDependencies.keys());
        });
        return { projectFolder, initialDependencyNames: Array.from(new Set(dependencyNames)) };
    });
}

export function collectBundleDependencies(
    target: ResolvedPackage,
    workspace: PackWorkspace
): BundleDependencyClosure {
    const extraFiles: FileDescription[] = [];
    const closure = {
        extraFiles,
        packageNames: new Set<string>(),
        peerRequirements: new Map<string, readonly string[]>(),
        packages: [ target ],
        pendingDependencyNames: new Set(target.analyzedBundle.linkedBundleDependencies.keys())
    };

    function appendBundleDependency(resolvedPackage: ResolvedPackage): void {
        const versioned = workspace.versionPackage(resolvedPackage);
        closure.packageNames.add(resolvedPackage.resolveOptions.name);
        closure.extraFiles.push({
            filePath: bundledInstalledDependencyPath(versioned.name, versioned.manifestFile.filePath),
            content: versioned.manifestFile.content,
            isExecutable: versioned.manifestFile.isExecutable
        });
        for (const entry of versioned.contents) {
            if (!entry.isGeneratedManifest) {
                closure.extraFiles.push({
                    filePath: bundledInstalledDependencyPath(versioned.name, entry.fileDescription.targetFilePath),
                    content: entry.fileDescription.content,
                    isExecutable: entry.fileDescription.isExecutable
                });
            }
        }
        closure.peerRequirements.set(resolvedPackage.resolveOptions.name, Object.keys(versioned.peerDependencies));
        closure.packages.push(resolvedPackage);
        for (const name of resolvedPackage.analyzedBundle.linkedBundleDependencies.keys()) {
            closure.pendingDependencyNames.add(name);
        }
    }

    closure.pendingDependencyNames.forEach(function (dependencyName) {
        const resolvedPackage = workspace.packagesByName.get(dependencyName);
        if (resolvedPackage !== undefined) {
            appendBundleDependency(resolvedPackage);
        }
    });

    return {
        extraFiles: closure.extraFiles,
        packageNames: closure.packageNames,
        peerRequirements: closure.peerRequirements,
        externalDependencySources: externalDependencySourcesFor(closure.packages)
    };
}
