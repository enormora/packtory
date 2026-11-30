import { map } from 'remeda';
import type { ExplicitSurface, ImplicitSurface, RootFileDescription } from './package-shape.ts';
import { bindModuleExports, type BoundModuleExports } from './public-root-modules.ts';
import { bindNamedRoots, getRoot } from './root-registry.ts';
import type { PackageSurface } from './surface.ts';

export type SurfaceSource<TRoot = RootFileDescription, TSurface extends PackageSurface = PackageSurface> = {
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

export type BoundPackageRoots<TRoot = RootFileDescription> = {
    readonly declaredSurface: PackageSurface;
    readonly manifestSurface: ManifestSurface<TRoot>;
    readonly roots: Readonly<Record<string, TRoot>>;
    readonly entryRoots: readonly TRoot[];
};

function explicitEntryRoots<TRoot extends RootFileDescription>(
    bundle: SurfaceSource<TRoot, ExplicitSurface>,
    surface: BoundExplicitSurface<TRoot>
): readonly TRoot[] {
    const modules = (surface.modules ?? []).map(function ({ root }) {
        return root;
    });
    const executables = (surface.executables ?? []).map(function ({ root }) {
        return root;
    });
    const privateRoots = (bundle.surface.packageInterface.privateRoots ?? []).map(function (identifier) {
        return getRoot(bundle, identifier);
    });
    return Array.from(new Set([ ...modules, ...executables, ...privateRoots ]));
}

const boundRootLayout = Symbol('bound package root layout');

export type PackageRootLayout<TRoot = RootFileDescription> = {
    readonly boundRoots: BoundPackageRoots<TRoot>;
    readonly [boundRootLayout]: true;
};

export function packageRoots<TRoot>(layout: PackageRootLayout<TRoot>): BoundPackageRoots<TRoot> {
    return layout.boundRoots;
}

export function bindPackageRootLayout<TRoot extends RootFileDescription>(
    bundle: SurfaceSource<TRoot>
): PackageRootLayout<TRoot> {
    const { surface, roots } = bundle;
    const base = { declaredSurface: surface, roots };
    if (surface.mode === 'explicit') {
        const explicit = { ...bundle, surface };
        const manifestSurface = bindExplicitManifestSurface(explicit, surface);
        return {
            [boundRootLayout]: true,
            boundRoots: { ...base, manifestSurface, entryRoots: explicitEntryRoots(explicit, manifestSurface) }
        };
    }
    if (surface.mode === 'implicit') {
        const manifestSurface = bindImplicitManifestSurface(bundle, surface);
        return {
            [boundRootLayout]: true,
            boundRoots: { ...base, manifestSurface, entryRoots: Object.values(roots) }
        };
    }
    return { [boundRootLayout]: true, boundRoots: { ...base, manifestSurface: surface, entryRoots: [] } };
}
