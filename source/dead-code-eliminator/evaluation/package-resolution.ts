import { constant } from 'remeda';
import type { Project, SourceFile } from 'ts-morph';
import { bundleProjectOf } from '../package-project.ts';

export type RuntimeModuleResolver = (
    moduleSpecifier: string,
    containingSourceFile: SourceFile
) => SourceFile | undefined;

type Resolution = { readonly module: SourceFile | undefined; };

const resolutions = new WeakMap<RuntimeModuleResolver, WeakMap<SourceFile, Map<string, Resolution>>>();

export function resolveModuleOnce(
    resolve: RuntimeModuleResolver,
    specifier: string,
    importer: SourceFile
): SourceFile | undefined {
    const byResolver = resolutions.get(resolve) ?? new WeakMap<SourceFile, Map<string, Resolution>>();
    resolutions.set(resolve, byResolver);
    const byImporter = byResolver.get(importer) ?? new Map<string, Resolution>();
    byResolver.set(importer, byImporter);
    const resolution = byImporter.get(specifier) ?? { module: resolve(specifier, importer) };
    byImporter.set(specifier, resolution);
    return resolution.module;
}

const resolverByProject = new WeakMap<Project, RuntimeModuleResolver>();
const resolveNothing: RuntimeModuleResolver = constant(undefined);

export function registerModuleResolver(project: Project, resolve: RuntimeModuleResolver): void {
    resolverByProject.set(project, resolve);
}

export function moduleResolverOf(source: SourceFile): RuntimeModuleResolver {
    return resolverByProject.get(bundleProjectOf(source.getProject())) ?? resolveNothing;
}

export function resolvePackageModule(specifier: string, importer: SourceFile): SourceFile | undefined {
    return resolveModuleOnce(moduleResolverOf(importer), specifier, importer);
}
