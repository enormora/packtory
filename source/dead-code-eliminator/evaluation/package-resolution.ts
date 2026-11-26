import type { SourceFile } from 'ts-morph';
import { resolveRuntimeModule, type RuntimeModuleResolver } from '../runtime-module-resolution.ts';

type Resolution = { readonly module: SourceFile | undefined; };

const resolutions = new WeakMap<SourceFile, Map<string, Resolution>>();

export function resolveModuleOnce(
    resolve: RuntimeModuleResolver,
    specifier: string,
    importer: SourceFile
): SourceFile | undefined {
    const byImporter = resolutions.get(importer) ?? new Map<string, Resolution>();
    resolutions.set(importer, byImporter);
    const resolution = byImporter.get(specifier) ?? { module: resolve(specifier, importer) };
    byImporter.set(specifier, resolution);
    return resolution.module;
}

export function resolvePackageModule(specifier: string, importer: SourceFile): SourceFile | undefined {
    return resolveModuleOnce(resolveRuntimeModule, specifier, importer);
}
