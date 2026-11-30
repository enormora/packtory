import type { DistributedOmit, Except } from 'type-fest';
import { readContinuousIntegrationEnvironment } from '../../bundle-emitter/repository-coherence.ts';
import type { PackageProcessor } from '../../packtory/package-processor.ts';
import { bindPackageRootLayout, packageRoots, type BoundPackageRoots } from '../../package-surface/manifest-surface.ts';
import type { RootFileDescription } from '../../resource-resolver/resolved-bundle.ts';
import type { PackageSurface } from '../../package-surface/surface.ts';
import {
    resolvePackageSurface,
    type PackageSurfaceRequest,
    type ResourceResolveOptions
} from '../../resource-resolver/resource-resolve-options.ts';
import { buildPackageProcessorComposition } from '../package-processor.composition.ts';

const { packageProcessor: operations } = buildPackageProcessorComposition({
    continuousIntegrationEnvironment: readContinuousIntegrationEnvironment(process.env)
});

type MainPackageManifest = ResourceResolveOptions['mainPackageManifest'];
type ManifestInput = Except<MainPackageManifest, 'type'> & { readonly type: unknown; };
type SurfaceInput = PackageSurfaceRequest & {
    readonly mainPackageManifest: ManifestInput;
};
type SurfaceOverrides = Pick<SurfaceInput, 'mainPackageManifest' | 'surface'>;
type LinkedPackage = Awaited<ReturnType<PackageProcessor['resolveAndLink']>>;
type RootedBundle = { readonly rootLayout: LinkedPackage['rootLayout']; };
type NamedRoots = {
    readonly roots: BoundPackageRoots<RootFileDescription>['roots'];
    readonly surface: PackageSurface;
};
type NamedDependency<TBundle extends RootedBundle> = Except<TBundle, 'rootLayout'> & NamedRoots;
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
type LinkedPackageWithRoots = Except<LinkedPackage, 'rootLayout'> & NamedRoots;
type BuiltPackage = Awaited<ReturnType<PackageProcessor['build']>>;
type PublicBuiltPackage = Except<BuiltPackage, 'rootLayout'>;
type PublicPublicationResult<T> = DistributedOmit<T, 'bundle'> & { readonly bundle: PublicBuiltPackage; };
type PreparedPublication = Awaited<ReturnType<PackageProcessor['tryBuildAndPublish']>>;
type FinalizedPublication = Awaited<ReturnType<PackageProcessor['publishPreparedPackage']>>;
type PublicPreparedPublication = PublicPublicationResult<PreparedPublication>;
type PublicFinalizedPublication = PublicPublicationResult<FinalizedPublication>;

function withPublicRoots(linked: LinkedPackage): LinkedPackageWithRoots {
    const { rootLayout, ...bundle } = linked;
    const { roots, declaredSurface } = packageRoots(rootLayout);
    return { ...bundle, roots, surface: declaredSurface };
}

function publicBuiltPackage(built: BuiltPackage): PublicBuiltPackage {
    const { rootLayout: _layout, ...bundle } = built;
    return bundle;
}

function bindDependency<TBundle extends NamedRoots & { readonly name: string; }>(
    bundle: TBundle
): RootedBundle & TBundle {
    return { ...bundle, rootLayout: bindPackageRootLayout(bundle) };
}

function bindDependencies<TBundle extends NamedRoots & { readonly name: string; }>(
    options: DependencyOptions<TBundle>
): DependencyOptions<RootedBundle & TBundle> {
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
        return publicBuiltPackage(built);
    },
    async resolveAndLink(options: LinkRequest): Promise<LinkedPackageWithRoots> {
        const linked = await operations.resolveAndLink({ ...prepareSurface(options), ...bindDependencies(options) });
        return withPublicRoots(linked);
    },
    async resolveAndLinkWithPromotedDeclarationCompanions(
        options: LinkRequest,
        promotions: DeclarationPromotions
    ): Promise<LinkedPackageWithRoots> {
        const linked = await operations.resolveAndLinkWithPromotedDeclarationCompanions(
            { ...prepareSurface(options), ...bindDependencies(options) },
            promotions
        );
        return withPublicRoots(linked);
    },
    async tryBuildAndPublish(
        { buildOptions, ...request }: PublicationRequest
    ): Promise<PublicPreparedPublication> {
        const result = await operations.tryBuildAndPublish({
            ...request,
            buildOptions: preparePublicationBuild(buildOptions)
        });
        return { ...result, bundle: publicBuiltPackage(result.bundle) };
    },
    async buildAndPublish(
        { buildOptions, ...request }: PublicationRequest
    ): Promise<PublicFinalizedPublication> {
        const result = await operations.buildAndPublish({
            ...request,
            buildOptions: preparePublicationBuild(buildOptions)
        });
        return { ...result, bundle: publicBuiltPackage(result.bundle) };
    },
    async publishPreparedPackage(
        options: Parameters<PackageProcessor['publishPreparedPackage']>[0],
        prepared: PublicPreparedPublication
    ): Promise<PublicFinalizedPublication> {
        const result = await operations.publishPreparedPackage(options, {
            ...prepared,
            bundle: bindDependency(prepared.bundle)
        });
        return { ...result, bundle: publicBuiltPackage(result.bundle) };
    }
};
