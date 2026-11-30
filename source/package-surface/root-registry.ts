import { map } from 'remeda';
import { rootFiles } from '../common/package-root.ts';
import type { RootFileDescription } from './package-shape.ts';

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

export function rootTargetFilePaths(roots: Iterable<RootFileDescription>): Iterable<string> {
    return Iterator.from(roots).flatMap(function (root) {
        return rootFiles(root).values().map(function (file) {
            return file.targetFilePath;
        });
    });
}
