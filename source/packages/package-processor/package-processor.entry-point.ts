import type { Except } from 'type-fest';
import { readContinuousIntegrationEnvironment } from '../../bundle-emitter/repository-coherence.ts';
import type { PackageProcessor } from '../../packtory/package-processor.ts';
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
type RetainedBuildInputs<TOptions extends SurfaceInput> = Except<TOptions, 'mainPackageManifest' | 'surface'>;
type SurfaceRequest<TOptions extends SurfaceInput> = RetainedBuildInputs<TOptions> & SurfaceOverrides;
type BuildRequest = SurfaceRequest<Parameters<PackageProcessor['build']>[0]>;
type LinkRequest = SurfaceRequest<Parameters<PackageProcessor['resolveAndLink']>[0]>;
type PublicationOptions = Parameters<PackageProcessor['buildAndPublish']>[0];
type PublicationRequest = Except<PublicationOptions, 'buildOptions'> & {
    readonly buildOptions: SurfaceRequest<PublicationOptions['buildOptions']>;
};
type DeclarationPromotions = Parameters<PackageProcessor['resolveAndLinkWithPromotedDeclarationCompanions']>[1];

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

export const packageProcessor = {
    ...operations,
    async build(options: BuildRequest): ReturnType<PackageProcessor['build']> {
        return operations.build(prepareSurface(options));
    },
    async resolveAndLink(options: LinkRequest): ReturnType<PackageProcessor['resolveAndLink']> {
        return operations.resolveAndLink(prepareSurface(options));
    },
    async resolveAndLinkWithPromotedDeclarationCompanions(
        options: LinkRequest,
        promotions: DeclarationPromotions
    ): ReturnType<PackageProcessor['resolveAndLinkWithPromotedDeclarationCompanions']> {
        return operations.resolveAndLinkWithPromotedDeclarationCompanions(prepareSurface(options), promotions);
    },
    async tryBuildAndPublish(
        { buildOptions, ...request }: PublicationRequest
    ): ReturnType<PackageProcessor['tryBuildAndPublish']> {
        return operations.tryBuildAndPublish({ ...request, buildOptions: prepareSurface(buildOptions) });
    },
    async buildAndPublish(
        { buildOptions, ...request }: PublicationRequest
    ): ReturnType<PackageProcessor['buildAndPublish']> {
        return operations.buildAndPublish({ ...request, buildOptions: prepareSurface(buildOptions) });
    }
};
