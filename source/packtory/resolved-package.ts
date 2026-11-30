import type { Except } from 'type-fest';
import type { PackageWithPlan } from '../configuration/package-graph-builder.ts';
import type { AnalyzedBundle } from '../dead-code-eliminator/analyzed-bundle.ts';
import type { ExternalDependency } from '../dependency-scanner/external-dependencies.ts';
import type { BundleSubstitutionSource } from '../linker/linked-bundle.ts';
import { exposeDeclaredRoots, type BundleWithDeclaredRoots } from '../package-surface/declared-package-roots.ts';
import type { BuildVersionedBundleOptions } from '../version-manager/versioned-bundle.ts';
import type { ResolveAndLinkOptions } from './map-configuration.ts';

export type ResolvedPackage = {
    readonly analyzedBundle: AnalyzedBundle;
    readonly resolveOptions: ResolveAndLinkOptions;
};

type PublicDependency = ExternalDependency & {
    readonly referencedFrom: readonly [string, ...(readonly string[])];
};

type PublicDependencyMaps = {
    readonly externalDependencies: ReadonlyMap<string, PublicDependency>;
    readonly linkedBundleDependencies: ReadonlyMap<string, PublicDependency>;
};

type PublicResolveOptions = Except<ResolveAndLinkOptions, 'bundleDependencies' | 'bundlePeerDependencies'> & {
    readonly bundleDependencies: readonly BundleWithDeclaredRoots<BundleSubstitutionSource>[];
    readonly bundlePeerDependencies: readonly BundleWithDeclaredRoots<BundleSubstitutionSource>[];
};

export type PublicResolvedPackage = {
    readonly name: string;
    readonly resolveOptions: PublicResolveOptions;
    readonly analyzedBundle:
        BundleWithDeclaredRoots<Except<AnalyzedBundle, keyof PublicDependencyMaps>> &
        PublicDependencyMaps;
};

export type ResolvedPackageForBuild = PackageWithPlan & ResolvedPackage;

export type CheckError = {
    readonly type: 'checks';
    readonly issues: readonly [string, ...(readonly string[])];
};

function versionedDependencies(
    dependencies: ResolveAndLinkOptions['bundleDependencies'],
    version: string
): BuildVersionedBundleOptions['bundleDependencies'] {
    return dependencies.map(function ({ name }) {
        return { name, version };
    });
}

export function versionOptionsForResolvedPackage(
    target: ResolvedPackage,
    version: string
): Except<BuildVersionedBundleOptions, 'substitutionPublicModuleSourcePaths'> {
    const { analyzedBundle, resolveOptions } = target;
    return {
        bundle: analyzedBundle,
        version,
        mainPackageManifest: resolveOptions.mainPackageManifest,
        bundleDependencies: versionedDependencies(resolveOptions.bundleDependencies, version),
        bundlePeerDependencies: versionedDependencies(resolveOptions.bundlePeerDependencies, version),
        additionalPackageManifestAttributes: resolveOptions.additionalPackageManifestAttributes,
        allowMutableSpecifiers: resolveOptions.allowMutableSpecifiers
    };
}

export function resolvedPackagesByName(packages: readonly ResolvedPackage[]): ReadonlyMap<string, ResolvedPackage> {
    return new Map(
        packages.values().map(function (entry) {
            return [ entry.resolveOptions.name, entry ] as const;
        })
    );
}

function publicDependencies(
    dependencies: AnalyzedBundle['externalDependencies']
): ReadonlyMap<string, PublicDependency> {
    return new Map(Array.from(dependencies, function ([ name, dependency ]) {
        const [ first, ...remaining ] = dependency.references;
        const laterPaths = new Set(remaining.map(function (reference) {
            return reference.targetFilePath;
        }));
        laterPaths.delete(first.targetFilePath);
        const referencedFrom = [ first.targetFilePath, ...laterPaths ] as const;
        return [ name, { ...dependency, referencedFrom } ];
    }));
}

export function publicResolvedPackages(packages: readonly ResolvedPackage[]): readonly PublicResolvedPackage[] {
    return packages.map(function ({ analyzedBundle, resolveOptions }) {
        return {
            name: resolveOptions.name,
            resolveOptions: {
                ...resolveOptions,
                bundleDependencies: resolveOptions.bundleDependencies.map(exposeDeclaredRoots),
                bundlePeerDependencies: resolveOptions.bundlePeerDependencies.map(exposeDeclaredRoots)
            },
            analyzedBundle: {
                ...exposeDeclaredRoots(analyzedBundle),
                externalDependencies: publicDependencies(analyzedBundle.externalDependencies),
                linkedBundleDependencies: publicDependencies(analyzedBundle.linkedBundleDependencies)
            }
        };
    });
}
