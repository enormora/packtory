import path from 'node:path';
import { TraceMap } from '@jridgewell/trace-mapping';
import { isPlainObject } from 'remeda';
import { changedPackageManifestFields } from '../changelog/package-manifest-fields.ts';
import { bundleRelativePath, isPackageManifestPath, packageManifestFilePath } from '../common/package-layout.ts';
import { compareValues } from '../common/sort-values.ts';
import type { AnalyzedBundle, AnalyzedBundleResource } from '../dead-code-eliminator/analyzed-bundle.ts';
import type { FileDescription } from '../file-manager/file-description.ts';
import type { FileManager } from '../file-manager/file-manager.ts';
import type { PublishedPackageManifest } from '../published-package/published-package.ts';

export type ChangelogSourceAttributionDependencies = {
    readonly fileManager: Pick<FileManager, 'checkReadability' | 'readFile'>;
    readonly repositoryFolder: string;
};

export type ManifestChangelogInputs = {
    readonly additionalPackageManifestAttributes?: Readonly<Record<string, unknown>> | undefined;
    readonly dependencies?: Readonly<Record<string, unknown>> | undefined;
    readonly imports?: Readonly<Record<string, unknown>> | undefined;
    readonly peerDependencies?: Readonly<Record<string, unknown>> | undefined;
};

const dependencyFieldNames = [ 'dependencies', 'optionalDependencies', 'peerDependencies' ] as const;
type DependencyFieldName = typeof dependencyFieldNames[number];
type CurrentManifestDependencies = Pick<PublishedPackageManifest, DependencyFieldName>;
type ManifestDependencyFields = Readonly<Partial<Record<DependencyFieldName, unknown>>>;

type ReferencedMap = {
    readonly content: string;
    readonly mapFilePath: string;
};

function sourceMappingPrefix(): string {
    return '//# sourceMappingURL=';
}

function sortUniqueValues(values: readonly string[]): readonly string[] {
    return Array.from(new Set(values)).toSorted(compareValues);
}

function hasEntries(value: Readonly<Record<string, unknown>> | undefined): boolean {
    return value !== undefined && Object.keys(value).length > 0;
}

function hasGeneratedManifestInputs(mainPackageManifest: ManifestChangelogInputs): boolean {
    return (
        hasEntries(mainPackageManifest.additionalPackageManifestAttributes) ||
        hasEntries(mainPackageManifest.dependencies) ||
        hasEntries(mainPackageManifest.peerDependencies) ||
        hasEntries(mainPackageManifest.imports)
    );
}

function parseJavaScriptObjectNotationRecord(content: string): Readonly<Record<string, unknown>> | undefined {
    const parsed = JSON.parse(content) as unknown;
    return isPlainObject(parsed) ? parsed : undefined;
}

function dependencyFieldFrom(
    manifest: ManifestDependencyFields,
    fieldName: DependencyFieldName
): Readonly<Record<string, unknown>> {
    const field = manifest[fieldName];
    return isPlainObject(field) ? field : {};
}

function changedDependencyNamesFor(
    previousManifest: Readonly<Record<string, unknown>>,
    currentManifest: CurrentManifestDependencies,
    fieldName: DependencyFieldName
): readonly string[] {
    const previousDependencies = dependencyFieldFrom(previousManifest, fieldName);
    const currentDependencies = fieldName === 'optionalDependencies'
        ? dependencyFieldFrom(currentManifest, fieldName)
        : currentManifest[fieldName] ?? {};
    const names = new Set([ ...Object.keys(previousDependencies), ...Object.keys(currentDependencies) ]);
    return Array
        .from(names)
        .filter(function (name) {
            return previousDependencies[name] !== currentDependencies[name];
        })
        .toSorted(compareValues);
}

function generatedDependencyVersion(
    versions: Readonly<Record<string, string>> | undefined,
    dependencyName: string
): string | undefined {
    return versions !== undefined && Object.hasOwn(versions, dependencyName) ? versions[dependencyName] : undefined;
}

function dependencyVersionFrom(
    manifest: CurrentManifestDependencies,
    dependencyName: string
): string | undefined {
    const version = generatedDependencyVersion(manifest.dependencies, dependencyName);
    if (version !== undefined) {
        return version;
    }
    const optionalVersion = dependencyFieldFrom(manifest, 'optionalDependencies')[dependencyName];
    return typeof optionalVersion === 'string'
        ? optionalVersion
        : generatedDependencyVersion(manifest.peerDependencies, dependencyName);
}

export function collectManifestChangelogSourceFiles(
    mainPackageManifest: ManifestChangelogInputs,
    additionalSourceFiles: readonly string[]
): readonly string[] {
    return [ ...hasGeneratedManifestInputs(mainPackageManifest) ? [ 'package.json' ] : [], ...additionalSourceFiles ];
}

function packageManifestInputFilePaths(): string {
    return '\0package.json\0package-lock.json\0npm-shrinkwrap.json' +
        '\0pnpm-lock.yaml\0yarn.lock\0';
}

export function isPackageManifestInputPath(filePath: string): boolean {
    return packageManifestInputFilePaths().includes(`\0${filePath}\0`);
}

export function packageManifestContentFrom(files: readonly FileDescription[]): string | undefined {
    return files
        .find(function (file) {
            return bundleRelativePath(file.filePath) === packageManifestFilePath;
        })
        ?.content;
}

export function changedPublishedManifestFields(
    publishedFiles: readonly FileDescription[],
    currentManifest: string
): readonly string[] {
    return changedPackageManifestFields(packageManifestContentFrom(publishedFiles) ?? '{}', currentManifest);
}

export function changedPackageManifestDependencyNames(
    previousManifestContent: string,
    currentManifest: CurrentManifestDependencies
): readonly string[] {
    const previousManifest = parseJavaScriptObjectNotationRecord(previousManifestContent);
    if (previousManifest === undefined) {
        return [];
    }

    return Array
        .from(
            new Set(
                dependencyFieldNames.flatMap(function (fieldName) {
                    return changedDependencyNamesFor(previousManifest, currentManifest, fieldName);
                })
            )
        )
        .toSorted(compareValues);
}

export function packageManifestDependencyVersions(
    manifest: CurrentManifestDependencies,
    dependencyNames: readonly string[]
): readonly { readonly name: string; readonly version: string; }[] {
    return dependencyNames
        .flatMap(function (name) {
            const version = dependencyVersionFrom(manifest, name);
            return version === undefined ? [] : { name, version };
        });
}

function isJavaScriptFile(filePath: string): boolean {
    return /\.[cm]?jsx?$/u.test(filePath);
}

function toRepositoryRelativePath(repositoryFolder: string, filePath: string): string {
    const relativePath = path.relative(repositoryFolder, filePath);
    if (relativePath === '' || relativePath.startsWith('..') || path.isAbsolute(relativePath)) {
        throw new Error(`Changelog source file "${filePath}" is outside repository folder "${repositoryFolder}"`);
    }
    return relativePath.split(path.sep).join('/');
}

function collectSourceMappingAddresses(fileContent: string): readonly string[] {
    return fileContent.split('\n').flatMap(function (line) {
        const prefix = sourceMappingPrefix();
        if (!line.startsWith(prefix)) {
            return [];
        }
        const sourceMappingAddress = line.slice(prefix.length);
        return sourceMappingAddress === '' ? [] : sourceMappingAddress;
    });
}

function parseTraceMap(mapFilePath: string, content: string): TraceMap {
    try {
        return new TraceMap(content);
    } catch (error: unknown) {
        throw new Error(`Failed to parse source map "${mapFilePath}"`, { cause: error });
    }
}

function resolveMapSource(mapFilePath: string, traceMap: TraceMap, source: string | null): string {
    if (source === null) {
        throw new Error(`Source map "${mapFilePath}" contains an empty source`);
    }
    return path.resolve(path.dirname(mapFilePath), traceMap.sourceRoot ?? '', source);
}

function resolveSingleSourceMappingAddress(
    inputFilePath: string,
    sourceMappingAddresses: readonly string[]
): string | undefined {
    if (sourceMappingAddresses.length > 1) {
        throw new Error(`Multiple sourceMappingURL references found in "${inputFilePath}"`);
    }

    return sourceMappingAddresses[0];
}

async function ensureMapIsReadable(
    dependencies: ChangelogSourceAttributionDependencies,
    inputFilePath: string,
    mapFilePath: string
): Promise<void> {
    const readability = await dependencies.fileManager.checkReadability(mapFilePath);
    if (!readability.isReadable) {
        throw new Error(`Source map "${mapFilePath}" referenced by "${inputFilePath}" is not readable`);
    }
}

async function readReferencedMap(
    dependencies: ChangelogSourceAttributionDependencies,
    inputFilePath: string
): Promise<ReferencedMap | undefined> {
    const fileContent = await dependencies.fileManager.readFile(inputFilePath);
    const sourceMappingAddress = resolveSingleSourceMappingAddress(
        inputFilePath,
        collectSourceMappingAddresses(fileContent)
    );

    if (sourceMappingAddress === undefined) {
        return undefined;
    }

    const mapFilePath = path.resolve(path.dirname(inputFilePath), sourceMappingAddress);
    await ensureMapIsReadable(dependencies, inputFilePath, mapFilePath);
    return {
        mapFilePath,
        content: await dependencies.fileManager.readFile(mapFilePath)
    };
}

async function attributeJavaScriptFile(
    dependencies: ChangelogSourceAttributionDependencies,
    inputFilePath: string
): Promise<readonly string[]> {
    const referencedMap = await readReferencedMap(dependencies, inputFilePath);
    if (referencedMap === undefined) {
        return [ toRepositoryRelativePath(dependencies.repositoryFolder, inputFilePath) ];
    }

    const traceMap = parseTraceMap(referencedMap.mapFilePath, referencedMap.content);
    return traceMap.sources.map(function (source) {
        return toRepositoryRelativePath(
            dependencies.repositoryFolder,
            resolveMapSource(referencedMap.mapFilePath, traceMap, source)
        );
    });
}

async function collectAttributedFiles(
    dependencies: ChangelogSourceAttributionDependencies,
    entry: AnalyzedBundleResource
): Promise<readonly string[]> {
    const {
        fileDescription: { inputFilePath }
    } = entry;
    if (isJavaScriptFile(inputFilePath)) {
        return attributeJavaScriptFile(dependencies, inputFilePath);
    }
    return [ toRepositoryRelativePath(dependencies.repositoryFolder, inputFilePath) ];
}

export async function attributeChangelogSourceFiles(
    dependencies: ChangelogSourceAttributionDependencies,
    analyzedBundle: AnalyzedBundle,
    additionalSourceFiles: readonly string[]
): Promise<readonly string[]> {
    const attributedFiles: string[] = Array.from(additionalSourceFiles);
    for (const entry of analyzedBundle.contents) {
        if (!entry.isGeneratedManifest) {
            attributedFiles.push(...await collectAttributedFiles(dependencies, entry));
        }
    }
    return sortUniqueValues(attributedFiles);
}

export async function attributeSelectedChangelogSourceFiles(
    dependencies: ChangelogSourceAttributionDependencies,
    analyzedBundle: AnalyzedBundle,
    additionalSourceFiles: readonly string[],
    selectedArtifactFiles: ReadonlySet<string>
): Promise<readonly string[]> {
    const attributedFiles: string[] = selectedArtifactFiles.has(packageManifestFilePath)
        ? additionalSourceFiles.filter(isPackageManifestPath)
        : [];
    for (const entry of analyzedBundle.contents) {
        const targetFilePath = bundleRelativePath(entry.fileDescription.targetFilePath);
        if (!entry.isGeneratedManifest && selectedArtifactFiles.has(targetFilePath)) {
            attributedFiles.push(...await collectAttributedFiles(dependencies, entry));
        }
    }
    return sortUniqueValues(attributedFiles);
}
