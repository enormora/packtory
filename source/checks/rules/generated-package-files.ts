import { ts as typescript } from 'ts-morph';
import { isPackageManifestRecord, parsePackageManifest } from './type-script-declaration-roots.ts';

export type PackageFile = {
    readonly filePath: string;
    readonly content: string;
};

function isPackageExportKey(key: string): boolean {
    return key === '.' || key.startsWith('./');
}

function hasConditionalRootExports(exportKeys: readonly string[]): boolean {
    return exportKeys.length > 0 && !exportKeys.some(isPackageExportKey);
}

function publicExportSubpaths(exportsField: unknown): readonly string[] {
    if (typeof exportsField === 'string' || Array.isArray(exportsField)) {
        return [ '.' ];
    }

    if (!isPackageManifestRecord(exportsField)) {
        return [];
    }

    const exportKeys = Object.keys(exportsField);
    const subpaths = exportKeys.filter(function (key) {
        return isPackageExportKey(key) && !key.includes('*') && exportsField[key] !== null;
    });
    if (subpaths.length > 0) {
        return subpaths;
    }

    return hasConditionalRootExports(exportKeys) ? [ '.' ] : [];
}

function publicEntrypointSpecifiers(packageName: string, manifestContent: string): readonly string[] {
    const manifest = parsePackageManifest(manifestContent);
    const exportSubpaths = publicExportSubpaths(manifest.exports);
    if (exportSubpaths.length > 0) {
        return exportSubpaths.map(function (subpath) {
            return subpath === '.' ? packageName : `${packageName}/${subpath.slice('./'.length)}`;
        });
    }

    return manifest.types === undefined && manifest.typings === undefined && manifest.main === undefined
        ? []
        : [ packageName ];
}

function importSource(specifiers: Iterable<string>): string {
    return Array
        .from(new Set(specifiers), function (specifier) {
            return `import ${JSON.stringify(specifier)};`;
        })
        .join('\n');
}

function publicEntrypointSource(packageName: string, packageFiles: readonly PackageFile[]): string {
    const manifestFile = packageFiles.find(function (packageFile) {
        return packageFile.filePath === 'package.json';
    });
    const specifiers = manifestFile === undefined ? [] : publicEntrypointSpecifiers(packageName, manifestFile.content);

    return importSource(specifiers);
}

export function isJavaScriptPath(filePath: string): boolean {
    return /\.(?:cjs|js|mjs)$/u.test(filePath);
}

function isPackageImportSpecifier(specifier: string): boolean {
    return !specifier.startsWith('./') &&
        !specifier.startsWith('../') &&
        !specifier.startsWith('/') &&
        !specifier.startsWith('#') &&
        !specifier.startsWith('node:');
}

function javaScriptPackageImportSource(packageFiles: readonly PackageFile[]): string {
    const specifiers = packageFiles
        .filter(function (packageFile) {
            return isJavaScriptPath(packageFile.filePath);
        })
        .flatMap(function (packageFile) {
            return typescript.preProcessFile(packageFile.content).importedFiles;
        })
        .map(function (importedFile) {
            return importedFile.fileName;
        })
        .filter(isPackageImportSpecifier);

    return importSource(specifiers);
}

export function generatedPackageFiles(
    packageName: string,
    packageFiles: readonly PackageFile[]
): readonly PackageFile[] {
    return [
        {
            filePath: '.packtory-consumer-entrypoints.ts',
            content: publicEntrypointSource(packageName, packageFiles)
        },
        { filePath: '.packtory-javascript-imports.ts', content: javaScriptPackageImportSource(packageFiles) }
    ]
        .filter(function (file) {
            return file.content.length > 0;
        })
        .map(function (file) {
            return { filePath: file.filePath, content: `${file.content}\n` };
        });
}
