export type RootFile = Readonly<Record<string, unknown>> | string;

export type ScriptRoot<TFile, TTypes> = {
    readonly javaScript: TFile;
    readonly declarationFile?: TTypes | undefined;
    readonly json?: never;
};
export type DeclarationRoot<TFile> = {
    readonly declarationFile: TFile;
    readonly javaScript?: never;
    readonly json?: never;
};
export type JsonRoot<TFile> = {
    readonly json: TFile;
    readonly javaScript?: never;
    readonly declarationFile?: never;
};
type CodeRoot<TFile, TTypes> = DeclarationRoot<TTypes> | ScriptRoot<TFile, TTypes>;
export type PackageRoot<File extends RootFile, Types extends RootFile = File> = CodeRoot<File, Types> | JsonRoot<File>;

export function hasScriptEntry<TFile extends RootFile, TDeclarationFile extends RootFile>(
    root: PackageRoot<TFile, TDeclarationFile>
): root is ScriptRoot<TFile, TDeclarationFile> {
    return root.javaScript !== undefined;
}

export function hasJsonEntry<TFile extends RootFile, TDeclarationFile extends RootFile>(
    root: PackageRoot<TFile, TDeclarationFile>
): root is JsonRoot<TFile> {
    return root.json !== undefined;
}

export function rootEntryFile<TFile extends RootFile, TDeclarationFile extends RootFile>(
    root: PackageRoot<TFile, TDeclarationFile>
): TDeclarationFile | TFile {
    if (hasScriptEntry(root)) {
        return root.javaScript;
    }
    if (hasJsonEntry(root)) {
        return root.json;
    }
    return root.declarationFile;
}

export function rootFiles<TFile extends RootFile, TDeclarationFile extends RootFile>(
    root: PackageRoot<TFile, TDeclarationFile>
): readonly [TDeclarationFile | TFile] | readonly [TFile, TDeclarationFile] {
    if (hasScriptEntry(root) && root.declarationFile !== undefined) {
        return [ root.javaScript, root.declarationFile ];
    }
    return [ rootEntryFile(root) ];
}
