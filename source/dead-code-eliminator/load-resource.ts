import type { Project } from 'ts-morph';
import { createSourcePreparation } from '../source-transformation/source-preparation.ts';
import { isCodeFile, isDeclarationCodeFile } from '../common/code-files.ts';
import type { LinkedBundleResource } from '../linker/linked-bundle.ts';
import type { PureImportTrust } from '../configuration/dead-code-elimination-settings.ts';
import type { CodeResourceSource, LoadedNonCodeResource, LoadedResource } from './loaded-resource.ts';
import { establishEvaluationEnvironment } from './evaluation/evaluation-environment-establishment.ts';
import { createRuntimeModuleResolver } from './runtime-module-resolution.ts';
import { extractTopLevelBindings } from './reachability/binding-extractor.ts';

function parseFilePathFor(resource: LinkedBundleResource): string {
    return `/.packtory-artifacts/${resource.fileDescription.targetFilePath}`;
}

function projectsForResources(createProject: () => Project): (resource: LinkedBundleResource) => Project {
    let runtimeProject: Project | null = null;
    let declarationProject: Project | null = null;
    return function (resource) {
        if (isDeclarationCodeFile(resource.fileDescription.targetFilePath)) {
            declarationProject = declarationProject ?? createProject();
            return declarationProject;
        }
        runtimeProject = runtimeProject ?? createProject();
        return runtimeProject;
    };
}

function loadResource(
    projectForResource: (resource: LinkedBundleResource) => Project,
    resource: LinkedBundleResource
): CodeResourceSource | LoadedNonCodeResource {
    if (
        resource.isExplicitlyIncluded || resource.isGeneratedManifest ||
        !isCodeFile(resource.fileDescription.targetFilePath)
    ) {
        return { resource, sourceFile: undefined };
    }
    const project = projectForResource(resource);
    const sourceFile = project.createSourceFile(
        parseFilePathFor(resource),
        resource.fileDescription.content,
        { overwrite: true }
    );
    return { resource, ...createSourcePreparation(sourceFile) };
}

function establishBundleEnvironment(
    loaded: readonly (CodeResourceSource | LoadedNonCodeResource)[],
    pureImports: readonly PureImportTrust[]
): void {
    const origins = loaded.flatMap(function (entry) {
        return entry.sourceFile === undefined ? [] : {
            sourceFile: entry.sourceFile,
            inputFilePath: entry.resource.fileDescription.inputFilePath,
            moduleReferences: entry.resource.moduleReferences
        };
    });
    establishEvaluationEnvironment(
        origins.map(function (origin) {
            return origin.sourceFile;
        }),
        pureImports,
        createRuntimeModuleResolver(origins)
    );
}

export function loadResources(
    createProject: () => Project,
    resources: readonly LinkedBundleResource[],
    pureImports: readonly PureImportTrust[]
): readonly LoadedResource[] {
    const projectForResource = projectsForResources(createProject);
    const loaded = resources.map(function (resource) {
        return loadResource(projectForResource, resource);
    });
    establishBundleEnvironment(loaded, pureImports);
    return loaded.map(function (entry) {
        if (entry.sourceFile === undefined) {
            return entry;
        }
        return { ...entry, bindings: extractTopLevelBindings(entry.sourceFile) };
    });
}
