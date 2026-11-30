import { map } from 'remeda';
import { rootFiles } from '../common/package-root.ts';
import type { BundleLike, ExplicitSurface, RootFileDescription } from './package-shape.ts';

type NamedRoots<TRoot extends RootFileDescription> = {
    readonly name: string;
    readonly roots: Readonly<Record<string, TRoot>>;
};

function lookupOwnRoot<TRoot extends RootFileDescription>(
    roots: NamedRoots<TRoot>['roots'],
    identifier: string
): TRoot | undefined {
    return Object.hasOwn(roots, identifier) ? roots[identifier] : undefined;
}

export function getRoot<TRoot extends RootFileDescription>(bundle: NamedRoots<TRoot>, rootIdentifier: string): TRoot {
    const root = lookupOwnRoot(bundle.roots, rootIdentifier);
    if (root === undefined) {
        throw new Error(`Package "${bundle.name}" references unknown root "${rootIdentifier}"`);
    }
    return root;
}

export function bindNamedRoots<TRoot extends RootFileDescription>(
    bundle: NamedRoots<TRoot>
): (identifier: string) => TRoot {
    const boundRoots = new Map<string, TRoot>();
    return function (identifier) {
        const root = boundRoots.get(identifier) ?? getRoot(bundle, identifier);
        boundRoots.set(identifier, root);
        return root;
    };
}

export type RootInputFilePaths = readonly [string, ...(readonly string[])];

export function rootInputFilePaths(root: RootFileDescription): RootInputFilePaths {
    return map(rootFiles(root), function (file) {
        return file.inputFilePath;
    });
}

function collectExplicitEntryRootIdentifiers(surface: ExplicitSurface): ReadonlySet<string> {
    const entryRootIdentifiers = new Set<string>();
    const { modules, executables, privateRoots } = surface.packageInterface;
    modules?.forEach(function ({ root }) {
        entryRootIdentifiers.add(root);
    });
    executables?.forEach(function ({ root }) {
        entryRootIdentifiers.add(root);
    });
    privateRoots?.forEach(function (root) {
        entryRootIdentifiers.add(root);
    });
    return entryRootIdentifiers;
}

export function rootTargetFilePaths(roots: Iterable<RootFileDescription>): Iterable<string> {
    return Iterator.from(roots).flatMap(function (root) {
        return rootFiles(root).values().map(function (file) {
            return file.targetFilePath;
        });
    });
}

export function getEntryRootTargetFilePaths(bundle: Pick<BundleLike, 'name' | 'roots' | 'surface'>): Iterable<string> {
    if (bundle.surface.mode === 'files') {
        return [];
    }
    if (bundle.surface.mode === 'implicit') {
        return rootTargetFilePaths(Object.values(bundle.roots));
    }

    const roots = collectExplicitEntryRootIdentifiers(bundle.surface).values().map(function (identifier) {
        const root = lookupOwnRoot(bundle.roots, identifier);
        if (root === undefined) {
            throw new Error(`Bundle "${bundle.name}" is missing root "${identifier}" referenced by its entry surface`);
        }
        return root;
    });
    return rootTargetFilePaths(roots);
}
