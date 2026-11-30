import type { Except } from 'type-fest';
import type { packageManifestFilePath } from '../common/package-layout.ts';
import type { AnalyzedBundle } from '../dead-code-eliminator/analyzed-bundle.ts';
import { packageRoots, type ManifestSurface } from '../package-surface/manifest-surface.ts';
import type { AdditionalPackageManifestAttributes, MainPackageManifest } from '../configuration/package-manifest.ts';
import type {
    PublishedPackage,
    PublishedPackageManifest,
    PublishedPackageWithManifest
} from '../published-package/published-package.ts';
import { buildBundleEntryFields, buildOptionalVersionedBundleFields } from './optional-bundle-fields.ts';
import { distributeDependencies } from './dependencies/versioned-bundle-dependencies.ts';
import { buildImportsField } from './imports/versioned-bundle-imports.ts';

export type BundlePackageManifest = PublishedPackageManifest;
type VersionedDependency = Pick<PublishedPackage, 'name' | 'version'>;

export type VersionedBundle = Except<PublishedPackage, 'contents'> & Pick<AnalyzedBundle, 'contents'>;

type PreparedVersionedBundle = {
    readonly bundle: VersionedBundle;
    readonly manifestSurface: ManifestSurface;
};
type VersionedBundleManifestFields = Pick<PublishedPackageWithManifest, 'packageManifest'> & {
    readonly manifestFile: {
        readonly content: string;
        readonly filePath: typeof packageManifestFilePath;
        readonly isExecutable: false;
    };
};
export type VersionedBundleWithManifest = VersionedBundle & VersionedBundleManifestFields;

export type BuildVersionedBundleOptions = {
    readonly bundle: AnalyzedBundle;
    readonly version: string;
    readonly mainPackageManifest: MainPackageManifest;
    readonly bundleDependencies: readonly VersionedDependency[];
    readonly bundlePeerDependencies: readonly VersionedDependency[];
    readonly additionalPackageManifestAttributes: AdditionalPackageManifestAttributes;
    readonly allowMutableSpecifiers: readonly string[];
    readonly substitutionPublicModuleSourcePaths?: ReadonlySet<string> | undefined;
};

export function buildVersionedBundle(options: BuildVersionedBundleOptions): PreparedVersionedBundle {
    const { bundle, version, mainPackageManifest, additionalPackageManifestAttributes } = options;

    const distributedDependencies = distributeDependencies(options);
    const importsField = buildImportsField(bundle, mainPackageManifest);
    const { exportsField, executableField, manifestSurface, representativeRoot } = buildBundleEntryFields(
        bundle,
        options.substitutionPublicModuleSourcePaths ?? new Set()
    );
    const mainFile = representativeRoot?.javaScript;
    const typesMainFile = representativeRoot?.declarationFile;
    const { roots, declaredSurface } = packageRoots(bundle.rootLayout);

    return {
        manifestSurface,
        bundle: {
            name: bundle.name,
            version,
            roots,
            rootLayout: bundle.rootLayout,
            surface: declaredSurface,
            dependencies: distributedDependencies.dependencies,
            peerDependencies: distributedDependencies.peerDependencies,
            exportsField,
            contents: bundle.contents,
            mainFile,
            additionalAttributes: additionalPackageManifestAttributes,
            packageType: mainPackageManifest.type,
            sideEffectsField: bundle.sideEffectsField,
            ...buildOptionalVersionedBundleFields({ importsField, executableField, typesMainFile })
        }
    };
}
