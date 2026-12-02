import type { PackageJson as PackageManifest } from 'type-fest';
import { hasProp as hasProperty, isEmpty } from 'remeda';
import type { ExecutableTargets } from '../../package-surface/package-shape.ts';
import type { VersionedBundle, BundlePackageManifest } from '../versioned-bundle.ts';

type PackageManifestSideEffectsValue = NonNullable<PackageManifest['sideEffects']>;

type PackageManifestMetadata = Pick<VersionedBundle, 'additionalAttributes' | 'name' | 'packageType' | 'version'>;
type PackageManifestEntries = Pick<
    VersionedBundle,
    'dependencies' | 'executableField' | 'exportsField' | 'importsField' | 'peerDependencies' | 'sideEffectsField'
>;
export type PackageManifestFields = PackageManifestEntries & PackageManifestMetadata;

function resolveSideEffectsValue(bundle: PackageManifestFields): boolean | readonly string[] | undefined {
    if (hasProperty(bundle.additionalAttributes, 'sideEffects')) {
        return undefined;
    }
    return bundle.sideEffectsField;
}

type PackageManifestImports = NonNullable<BundlePackageManifest['imports']>;

function buildSideEffectsEntry(
    sideEffects: boolean | readonly string[] | undefined
): Record<PropertyKey, never> | { readonly sideEffects: PackageManifestSideEffectsValue; } {
    if (sideEffects === undefined) {
        return {};
    }
    return { sideEffects: typeof sideEffects === 'boolean' ? sideEffects : Array.from(sideEffects) };
}

function buildImportsEntry(
    importsField: VersionedBundle['importsField']
): Record<PropertyKey, never> | { readonly imports: PackageManifestImports; } {
    return importsField === undefined ? {} : { imports: { ...importsField } };
}

function buildExecutableEntry(
    executableField: VersionedBundle['executableField']
): Record<PropertyKey, never> | { readonly bin: ExecutableTargets; } {
    return executableField === undefined ? {} : { bin: executableField };
}

export function buildPackageManifest(bundle: PackageManifestFields): BundlePackageManifest {
    const sideEffects = resolveSideEffectsValue(bundle);
    const sideEffectsEntry = buildSideEffectsEntry(sideEffects);
    const importsEntry = buildImportsEntry(bundle.importsField);
    const executableEntry = buildExecutableEntry(bundle.executableField);

    const packageManifest: BundlePackageManifest = {
        ...bundle.additionalAttributes,
        exports: bundle.exportsField,
        name: bundle.name,
        version: bundle.version,
        type: bundle.packageType,
        ...sideEffectsEntry,
        ...importsEntry,
        ...executableEntry,
        ...isEmpty(bundle.dependencies) ? {} : { dependencies: bundle.dependencies },
        ...isEmpty(bundle.peerDependencies) ? {} : { peerDependencies: bundle.peerDependencies }
    };

    return packageManifest;
}
