import { hasJsonEntry, hasScriptEntry, type PackageRoot, type RootFile } from '../common/package-root.ts';
import type { LocalFile } from '../dependency-scanner/dependency-graph.ts';

export type RootRequests<TFile extends RootFile, TEntry> = {
    readonly javaScript: (file: TFile) => TEntry;
    readonly declaration: (file: TFile) => TEntry;
    readonly json: (file: TFile) => TEntry;
};

type LoadRootFile<TEntry, TFile extends RootFile> = (file: TEntry) => Promise<TFile> | TFile;
type LoadRoot<TEntry> = <TFile extends RootFile>(load: LoadRootFile<TEntry, TFile>) => Promise<PackageRoot<TFile>>;
export type LoadBundleRoots<TEntry = LocalFile> = <TFile extends RootFile>(
    load: LoadRootFile<TEntry, TFile>
) => Promise<Readonly<Record<string, PackageRoot<TFile>>>>;

function requestScriptRoot<TFile extends RootFile, TEntry>(
    script: TFile,
    declaration: TFile | undefined,
    request: RootRequests<TFile, TEntry>
): LoadRoot<TEntry> {
    const javaScript = request.javaScript(script);
    if (declaration === undefined) {
        return async function (load) {
            return { javaScript: await load(javaScript), declarationFile: undefined };
        };
    }

    const declarationFile = request.declaration(declaration);
    return async function (load) {
        const [ loadedScript, loadedDeclaration ] = await Promise.all([ load(javaScript), load(declarationFile) ]);
        return { javaScript: loadedScript, declarationFile: loadedDeclaration };
    };
}

function requestRoot<TFile extends RootFile, TEntry>(
    root: PackageRoot<TFile>,
    request: RootRequests<TFile, TEntry>
): LoadRoot<TEntry> {
    if (hasJsonEntry(root)) {
        const json = request.json(root.json);
        return async function (load) {
            return { json: await load(json) };
        };
    }
    if (!hasScriptEntry(root)) {
        const declarationFile = request.declaration(root.declarationFile);
        return async function (load) {
            return { declarationFile: await load(declarationFile) };
        };
    }

    return requestScriptRoot(root.javaScript, root.declarationFile, request);
}

export function requestBundleRoots<TFile extends RootFile, TEntry>(
    roots: Readonly<Record<string, PackageRoot<TFile>>>,
    request: RootRequests<TFile, TEntry>
): LoadBundleRoots<TEntry> {
    const requested = Object.entries(roots).map(function ([ identifier, root ]) {
        return [ identifier, requestRoot(root, request) ] as const;
    });
    return async function (load) {
        const loaded = await Promise.all(requested.map(async function ([ identifier, loadRoot ]) {
            return [ identifier, await loadRoot(load) ] as const;
        }));
        return Object.fromEntries(loaded);
    };
}
