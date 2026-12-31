import path from 'node:path';
import { ts as typeScript, type Project, type SourceFile } from 'ts-morph';
import { isRelativeOrAbsoluteSpecifier, packageSpecifierFrom, type PackageSpecifier } from './package-specifier.ts';
import { isRecord, runtimePackageFilePath, type PackageManifest } from './package-exports-target.ts';

type TypescriptModuleFilePathResolution = {
    readonly moduleSpecifier: string;
    readonly containingSourceFile: Readonly<SourceFile>;
    readonly containingFilePath: string;
};
type PackageTypeLookup = {
    readonly filePath: string;
    readonly containingSourceFile: Readonly<SourceFile>;
};

function hostFileExists(sourceFile: Readonly<SourceFile>, filePath: string): boolean {
    return sourceFile.getProject().getModuleResolutionHost().fileExists(filePath);
}

function readPackageManifestContent(sourceFile: Readonly<SourceFile>, filePath: string): string {
    return String(sourceFile.getProject().getModuleResolutionHost().readFile(filePath));
}

function ancestorFolderPaths(startPath: string): readonly string[] {
    const start = path.resolve(startPath);
    const { root } = path.parse(start);
    const directorySegments = path
        .relative(root, start)
        .split(path.sep);

    return Array.from({ length: directorySegments.length + 1 }, function (_unusedValue, ancestorOffset) {
        return path.join(root, ...directorySegments.slice(0, directorySegments.length - ancestorOffset));
    });
}

function packageLookupDirectories(containingFilePath: string): readonly string[] {
    return ancestorFolderPaths(path.dirname(containingFilePath));
}

function packageRootPath(
    specifier: PackageSpecifier,
    containingSourceFile: Readonly<SourceFile>,
    containingFilePath: string
): string | undefined {
    for (const directory of packageLookupDirectories(containingFilePath)) {
        const packageRoot = path.join(directory, 'node_modules', specifier.packageName);
        if (hostFileExists(containingSourceFile, path.join(packageRoot, 'package.json'))) {
            return packageRoot;
        }
    }
    return undefined;
}

function stringProperty(record: Readonly<Record<string, unknown>>, key: string): string | undefined {
    const value = record[key];
    return typeof value === 'string' ? value : undefined;
}

function parseJavaScriptObjectNotationObject(content: string): unknown {
    let parsed: unknown = null;
    try {
        parsed = JSON.parse(content) as unknown;
    } catch {
    }
    return parsed;
}

function parsePackageManifest(content: string): Readonly<Record<string, unknown>> | undefined {
    const parsed = parseJavaScriptObjectNotationObject(content);
    return isRecord(parsed) ? parsed : undefined;
}

type ParsedManifest = { readonly manifest: Readonly<Record<string, unknown>> | undefined; };

const parsedManifestsByProject = new WeakMap<Project, Map<string, ParsedManifest>>();

function parsedManifestAt(
    containingSourceFile: Readonly<SourceFile>,
    filePath: string
): Readonly<Record<string, unknown>> | undefined {
    const project = containingSourceFile.getProject();
    const parsedManifests = parsedManifestsByProject.get(project) ?? new Map<string, ParsedManifest>();
    parsedManifestsByProject.set(project, parsedManifests);
    const known = parsedManifests.get(filePath) ?? {
        manifest: parsePackageManifest(readPackageManifestContent(containingSourceFile, filePath))
    };
    parsedManifests.set(filePath, known);
    return known.manifest;
}

function readPackageManifest(
    packageRoot: string,
    containingSourceFile: Readonly<SourceFile>
): PackageManifest | undefined {
    const parsed = parsedManifestAt(containingSourceFile, path.join(packageRoot, 'package.json'));
    if (parsed === undefined) {
        return undefined;
    }
    return {
        type: stringProperty(parsed, 'type'),
        exports: parsed.exports,
        main: stringProperty(parsed, 'main')
    };
}

function packageManifestPathsFor(filePath: string): readonly string[] {
    return ancestorFolderPaths(path.dirname(filePath)).map(function (folderPath) {
        return path.join(folderPath, 'package.json');
    });
}

export function packageTypeForResolvedFilePath(input: PackageTypeLookup): string | undefined {
    const { containingSourceFile, filePath } = input;
    for (const packageManifestPath of packageManifestPathsFor(filePath)) {
        if (hostFileExists(containingSourceFile, packageManifestPath)) {
            const manifest = parsedManifestAt(containingSourceFile, packageManifestPath);
            return manifest === undefined ? undefined : stringProperty(manifest, 'type');
        }
    }
    return undefined;
}

export function resolveTypescriptModuleFilePath(input: TypescriptModuleFilePathResolution): string | undefined {
    const { moduleSpecifier, containingSourceFile, containingFilePath } = input;
    const project = containingSourceFile.getProject();
    return typeScript
        .resolveModuleName(
            moduleSpecifier,
            containingFilePath,
            project.getCompilerOptions(),
            project.getModuleResolutionHost()
        )
        .resolvedModule
        ?.resolvedFileName;
}

function runtimePackageResolution(
    input: TypescriptModuleFilePathResolution,
    specifier: PackageSpecifier
): string | undefined {
    const { containingSourceFile, containingFilePath } = input;
    const packageRoot = packageRootPath(specifier, containingSourceFile, containingFilePath);
    if (packageRoot === undefined) {
        return resolveTypescriptModuleFilePath(input);
    }
    const manifest = readPackageManifest(packageRoot, containingSourceFile);
    return manifest === undefined ? undefined : runtimePackageFilePath(packageRoot, manifest, specifier);
}

function runtimeRelativeResolution(input: TypescriptModuleFilePathResolution): string | undefined {
    const { moduleSpecifier, containingSourceFile, containingFilePath } = input;
    const resolved = path.resolve(path.dirname(containingFilePath), moduleSpecifier);
    const candidates = path.extname(resolved) === ''
        ? [ resolved, `${resolved}.mjs`, `${resolved}.js` ]
        : [ resolved ];
    return candidates.find(function (candidate) {
        return hostFileExists(containingSourceFile, candidate);
    });
}

export function resolveRuntimeModuleFilePath(input: TypescriptModuleFilePathResolution): string | undefined {
    const { moduleSpecifier } = input;
    if (isRelativeOrAbsoluteSpecifier(moduleSpecifier)) {
        return runtimeRelativeResolution(input);
    }
    const packageSpecifier = packageSpecifierFrom(moduleSpecifier);
    return packageSpecifier === undefined
        ? resolveTypescriptModuleFilePath(input)
        : runtimePackageResolution(input, packageSpecifier);
}
