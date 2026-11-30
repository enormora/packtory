import type { AdditionalFileDescription } from '../configuration/additional-files.ts';
import type { MainPackageManifest } from '../configuration/package-manifest.ts';
import type { Root } from '../configuration/root.ts';
import { implicitPackageSurface, type PackageSurface } from '../package-surface/surface.ts';

type Roots = Readonly<Record<string, Root>>;

export type ResourceResolveOptions = {
    readonly sourcesFolder: string;
    readonly name: string;
    readonly exportPackageManifest?: true | undefined;
    readonly includeSourceMapFiles: boolean;
    readonly additionalFiles: readonly (AdditionalFileDescription | string)[];
    readonly mainPackageManifest: MainPackageManifest;
    readonly roots: Roots;
    readonly surface: PackageSurface;
};

export type PackageSurfaceRequest = Pick<ResourceResolveOptions, 'roots'> & {
    readonly surface?: PackageSurface | undefined;
};

function defaultPackageSurface(roots: Roots): PackageSurface {
    const [ firstRootIdentifier ] = Object.keys(roots);
    return firstRootIdentifier === undefined ? { mode: 'files' } : implicitPackageSurface(firstRootIdentifier);
}

export function resolvePackageSurface(options: PackageSurfaceRequest): PackageSurface {
    const { roots, surface } = options;
    return surface ?? defaultPackageSurface(roots);
}
