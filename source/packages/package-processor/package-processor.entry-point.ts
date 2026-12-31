import type { DistributedOmit, Except } from 'type-fest';
import { readContinuousIntegrationEnvironment } from '../../bundle-emitter/repository-coherence.ts';
import type { PackageProcessor } from '../../packtory/package-processing/package-processor.ts';
import { bindPackageRootLayout } from '../../package-surface/manifest-surface.ts';
import { exposeDeclaredRoots, type BundleWithDeclaredRoots } from '../../package-surface/declared-package-roots.ts';
import type { PackageSurface } from '../../package-surface/surface.ts';
import {
    resolvePackageSurface,
    type PackageSurfaceRequest,
    type ResourceResolveOptions
} from '../../resource-resolver/resource-resolve-options.ts';
import { createPackageProcessing } from '../../packtory/package-processing/package-processing.entry-point.ts';

const { packageProcessor: operations } = createPackageProcessing({
    continuousIntegrationEnvironment: readContinuousIntegrationEnvironment(process.env)
}, undefined);

type MainPackageManifest = ResourceResolveOptions['mainPackageManifest'];
type ManifestInput = Except<MainPackageManifest, 'type'> & { readonly type: unknown; };
type SurfaceInput = PackageSurfaceRequest & {
    readonly mainPackageManifest: ManifestInput;
};
type SurfaceOverrides = Pick<SurfaceInput, 'mainPackageManifest' | 'surface'>;
type LinkedPackage = Awaited<ReturnType<PackageProcessor['resolveAndLink']>>;
type RootedBundle = { readonly rootLayout: LinkedPackage['rootLayout']; };
type NamedDependency<TBundle extends RootedBundle> = BundleWithDeclaredRoots<TBundle>;
type DependencyOptions<TBundle = RootedBundle> = {
    readonly bundleDependencies: readonly TBundle[];
    readonly bundlePeerDependencies: readonly TBundle[];
};
type SurfaceRequest<TOptions extends DependencyOptions & SurfaceInput> =
    Except<TOptions, keyof DependencyOptions | keyof SurfaceOverrides> &
    SurfaceOverrides &
    {
        readonly bundleDependencies: readonly NamedDependency<TOptions['bundleDependencies'][number]>[];
        readonly bundlePeerDependencies: readonly NamedDependency<TOptions['bundlePeerDependencies'][number]>[];
    };
type BuildRequest = SurfaceRequest<Parameters<PackageProcessor['build']>[0]>;
type LinkRequest = SurfaceRequest<Parameters<PackageProcessor['resolveAndLink']>[0]>;
type PublicationOptions = Parameters<PackageProcessor['buildAndPublish']>[0];
type PublishBuildOptions = PublicationOptions['buildOptions'];
type PublicationBuildRequest = Except<SurfaceRequest<PublishBuildOptions>, 'bundleDependencyClosure'> & {
    readonly bundleDependencyClosure: readonly NamedDependency<
        PublishBuildOptions['bundleDependencyClosure'][number]
    >[];
};
type PublicationRequest = Except<PublicationOptions, 'buildOptions'> & {
    readonly buildOptions: PublicationBuildRequest;
};
type DeclarationPromotions = Parameters<PackageProcessor['resolveAndLinkWithPromotedDeclarationCompanions']>[1];
type LinkedPackageWithRoots = BundleWithDeclaredRoots<LinkedPackage>;
type BuiltPackage = Awaited<ReturnType<PackageProcessor['build']>>;
type PublicBuiltPackage = BundleWithDeclaredRoots<BuiltPackage>;
type PublicPublicationResult<T> = DistributedOmit<T, 'bundle'> & { readonly bundle: PublicBuiltPackage; };
type PreparedPublication = Awaited<ReturnType<PackageProcessor['tryBuildAndPublish']>>;
type FinalizedPublication = Awaited<ReturnType<PackageProcessor['publishPreparedPackage']>>;
type PublicPreparedPublication = PublicPublicationResult<PreparedPublication>;
type PublicFinalizedPublication = PublicPublicationResult<FinalizedPublication>;

type NamedRoots = Pick<PublicBuiltPackage, 'roots' | 'surface'>;
type BoundDependency<TBundle> = Pick<TBundle, Exclude<keyof TBundle, keyof NamedRoots>> & RootedBundle;

function bindDependency<TBundle extends NamedRoots & { readonly name: string; }>(
    bundle: TBundle
): BoundDependency<TBundle> {
    const { roots, surface, ...fields } = bundle;
    return { ...fields, rootLayout: bindPackageRootLayout({ name: bundle.name, roots, surface }) };
}

function bindDependencies<TBundle extends NamedRoots & { readonly name: string; }>(
    options: DependencyOptions<TBundle>
): DependencyOptions<BoundDependency<TBundle>> {
    const { bundleDependencies, bundlePeerDependencies } = options;
    return {
        bundleDependencies: bundleDependencies.map(bindDependency),
        bundlePeerDependencies: bundlePeerDependencies.map(bindDependency)
    };
}

function isModuleManifest(manifest: ManifestInput): manifest is MainPackageManifest {
    return manifest.type === 'module';
}

type PreparedSurfaceRequest<TOptions extends SurfaceInput> = Except<TOptions, 'mainPackageManifest' | 'surface'> & {
    readonly mainPackageManifest: MainPackageManifest;
    readonly surface: PackageSurface;
};

function prepareSurface<TOptions extends SurfaceInput>(options: TOptions): PreparedSurfaceRequest<TOptions> {
    const { mainPackageManifest } = options;
    if (!isModuleManifest(mainPackageManifest)) {
        throw new Error('mainPackageManifest.type must be "module"');
    }
    return { ...options, mainPackageManifest, surface: resolvePackageSurface(options) };
}

function preparePublicationBuild(options: PublicationBuildRequest): PublishBuildOptions {
    return {
        ...prepareSurface(options),
        ...bindDependencies(options),
        bundleDependencyClosure: options.bundleDependencyClosure.map(bindDependency)
    };
}

export const packageProcessor = {
    async build(options: BuildRequest): Promise<PublicBuiltPackage> {
        const built = await operations.build({ ...prepareSurface(options), ...bindDependencies(options) });
        return exposeDeclaredRoots(built);
    },
    async resolveAndLink(options: LinkRequest): Promise<LinkedPackageWithRoots> {
        const linked = await operations.resolveAndLink({ ...prepareSurface(options), ...bindDependencies(options) });
        return exposeDeclaredRoots(linked);
    },
    async resolveAndLinkWithPromotedDeclarationCompanions(
        options: LinkRequest,
        promotions: DeclarationPromotions
    ): Promise<LinkedPackageWithRoots> {
        const linked = await operations.resolveAndLinkWithPromotedDeclarationCompanions(
            { ...prepareSurface(options), ...bindDependencies(options) },
            promotions
        );
        return exposeDeclaredRoots(linked);
    },
    async tryBuildAndPublish(
        { buildOptions, ...request }: PublicationRequest
    ): Promise<PublicPreparedPublication> {
        const result = await operations.tryBuildAndPublish({
            ...request,
            buildOptions: preparePublicationBuild(buildOptions)
        });
        return { ...result, bundle: exposeDeclaredRoots(result.bundle) };
    },
    async buildAndPublish(
        { buildOptions, ...request }: PublicationRequest
    ): Promise<PublicFinalizedPublication> {
        const result = await operations.buildAndPublish({
            ...request,
            buildOptions: preparePublicationBuild(buildOptions)
        });
        return { ...result, bundle: exposeDeclaredRoots(result.bundle) };
    },
    async publishPreparedPackage(
        options: Parameters<PackageProcessor['publishPreparedPackage']>[0],
        prepared: PublicPreparedPublication
    ): Promise<PublicFinalizedPublication> {
        const result = await operations.publishPreparedPackage(options, {
            ...prepared,
            bundle: bindDependency(prepared.bundle)
        });
        return { ...result, bundle: exposeDeclaredRoots(result.bundle) };
    }
};
