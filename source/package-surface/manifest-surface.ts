import { map } from 'remeda';
import type { ExplicitSurface, ImplicitSurface, RootFileDescription } from './package-shape.ts';
import { bindModuleExports, type BoundModuleExports } from './public-root-modules.ts';
import { bindNamedRoots, getRoot } from './root-registry.ts';
import type { PackageSurface } from './surface.ts';

type SurfaceSource<TRoot, TSurface extends PackageSurface = PackageSurface> = {
    readonly name: string;
    readonly roots: Readonly<Record<string, TRoot>>;
    readonly surface: TSurface;
};

type BoundExecutable<TRoot> = {
    readonly name: string;
    readonly root: TRoot;
};

type BoundExecutables<TRoot> = readonly [BoundExecutable<TRoot>, ...(readonly BoundExecutable<TRoot>[])];

type WithModules<TRoot> = {
    readonly modules: BoundModuleExports<TRoot>;
    readonly executables: BoundExecutables<TRoot> | undefined;
};

type ExecutablesOnly<TRoot> = {
    readonly modules: undefined;
    readonly executables: BoundExecutables<TRoot>;
};

type ExplicitMode = { readonly mode: 'explicit'; };
type BoundExplicitEntries<TRoot> = ExecutablesOnly<TRoot> | WithModules<TRoot>;

export type BoundExplicitSurface<TRoot = RootFileDescription> = BoundExplicitEntries<TRoot> & ExplicitMode;

export type BoundImplicitSurface<TRoot = RootFileDescription> = {
    readonly mode: 'implicit';
    readonly defaultRoot: TRoot;
    readonly defaultRootIdentifier: string;
};

type FileSurface = Extract<PackageSurface, { readonly mode: 'files'; }>;
type ModuleManifestSurface<TRoot> = BoundExplicitSurface<TRoot> | BoundImplicitSurface<TRoot>;

export type ManifestSurface<TRoot = RootFileDescription> = FileSurface | ModuleManifestSurface<TRoot>;
type ExplicitPublicModules = Pick<BoundExplicitSurface, 'mode' | 'modules'>;
export type PublicModuleSurface = BoundImplicitSurface | ExplicitPublicModules | FileSurface;

type Executable = BoundExecutable<string>;

type RootSource<TRoot> = Pick<SurfaceSource<TRoot>, 'name' | 'roots'>;

function bindImplicitManifestSurface<TRoot extends RootFileDescription>(
    bundle: RootSource<TRoot>,
    surface: ImplicitSurface
): BoundImplicitSurface<TRoot> {
    return {
        mode: 'implicit',
        defaultRoot: getRoot(bundle, surface.defaultModuleRoot),
        defaultRootIdentifier: surface.defaultModuleRoot
    };
}

function bindExplicitManifestSurface<TRoot extends RootFileDescription>(
    bundle: RootSource<TRoot>,
    surface: ExplicitSurface
): BoundExplicitSurface<TRoot> {
    const bindRoot = bindNamedRoots(bundle);
    const { modules, executables } = surface.packageInterface;
    function bindExecutable(entry: Executable): BoundExecutable<TRoot> {
        return { name: entry.name, root: bindRoot(entry.root) };
    }
    if (modules === undefined) {
        return { mode: 'explicit', modules, executables: map(executables, bindExecutable) };
    }
    return {
        mode: 'explicit',
        modules: bindModuleExports(modules, bindRoot),
        executables: executables === undefined ? undefined : map(executables, bindExecutable)
    };
}

export function bindPublicModuleSurface(bundle: SurfaceSource<RootFileDescription>): PublicModuleSurface {
    const { surface } = bundle;
    if (surface.mode === 'files') {
        return surface;
    }
    if (surface.mode === 'implicit') {
        return bindImplicitManifestSurface(bundle, surface);
    }
    const { modules } = surface.packageInterface;
    return {
        mode: 'explicit',
        modules: modules === undefined ? undefined : bindModuleExports(modules, bindNamedRoots(bundle))
    };
}

export function bindManifestSurface<TRoot extends RootFileDescription>(
    bundle: SurfaceSource<TRoot, ExplicitSurface>
): BoundExplicitSurface<TRoot>;
export function bindManifestSurface<TRoot extends RootFileDescription>(
    bundle: SurfaceSource<TRoot, ImplicitSurface>
): BoundImplicitSurface<TRoot>;
export function bindManifestSurface<TRoot extends RootFileDescription>(
    bundle: SurfaceSource<TRoot, FileSurface>
): FileSurface;
export function bindManifestSurface<TRoot extends RootFileDescription>(
    bundle: SurfaceSource<TRoot>
): ManifestSurface<TRoot>;
export function bindManifestSurface<TRoot extends RootFileDescription>(
    bundle: SurfaceSource<TRoot>
): ManifestSurface<TRoot> {
    const { surface } = bundle;
    if (surface.mode === 'files') {
        return surface;
    }
    return surface.mode === 'implicit'
        ? bindImplicitManifestSurface(bundle, surface)
        : bindExplicitManifestSurface(bundle, surface);
}
