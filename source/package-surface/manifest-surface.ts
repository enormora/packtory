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
    surface: ExplicitSurface,
    bindRoot: (identifier: string) => TRoot
): BoundExplicitSurface<TRoot> {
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

type ExplicitRootEntries<TRoot> = {
    readonly declaredSurface: ExplicitSurface;
    readonly manifestSurface: BoundExplicitSurface<TRoot>;
    readonly entryRoots: readonly TRoot[];
};

function bindExplicitRootEntries<TRoot extends RootFileDescription>(
    bundle: RootSource<TRoot>,
    declaredSurface: ExplicitSurface
): ExplicitRootEntries<TRoot> {
    const { bind, boundRoots } = bindNamedRoots(bundle);
    const manifestSurface = bindExplicitManifestSurface(declaredSurface, bind);
    const { privateRoots } = declaredSurface.packageInterface;
    if (privateRoots !== undefined) {
        for (const identifier of privateRoots) {
            bind(identifier);
        }
    }
    return { declaredSurface, manifestSurface, entryRoots: boundRoots() };
}

const boundRootLayout = Symbol('bound package root layout');

type FileRootEntries = {
    readonly declaredSurface: FileSurface;
    readonly manifestSurface: FileSurface;
    readonly entryRoots: readonly [];
};

type ImplicitRootEntries<TRoot> = {
    readonly declaredSurface: ImplicitSurface;
    readonly manifestSurface: BoundImplicitSurface<TRoot>;
    readonly entryRoots: readonly TRoot[];
};

export type PackageRootLayout<TRoot = RootFileDescription> = {
    readonly [boundRootLayout]: true;
    readonly roots: Readonly<Record<string, TRoot>>;
} & (ExplicitRootEntries<TRoot> | FileRootEntries | ImplicitRootEntries<TRoot>);

export function bindPackageRootLayout<TRoot extends RootFileDescription>(
    bundle: SurfaceSource<TRoot>
): PackageRootLayout<TRoot> {
    const { surface, roots } = bundle;
    const base = { [boundRootLayout]: true as const, roots };
    if (surface.mode === 'explicit') {
        return { ...base, ...bindExplicitRootEntries(bundle, surface) };
    }
    if (surface.mode === 'implicit') {
        const manifestSurface = bindImplicitManifestSurface(bundle, surface);
        return { ...base, declaredSurface: surface, manifestSurface, entryRoots: Object.values(roots) };
    }
    return { ...base, declaredSurface: surface, manifestSurface: surface, entryRoots: [] };
}
