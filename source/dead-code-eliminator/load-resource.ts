import type { Project } from 'ts-morph';
import { createSourcePreparation, type SourcePreparation } from '../source-transformation/source-preparation.ts';
import { isCodeFile, isDeclarationCodeFile } from '../common/code-files.ts';
import type { LinkedBundleResource, LinkedDiscoveredResource } from '../linker/linked-bundle.ts';
import type { PureImportTrust } from '../configuration/dead-code-elimination-settings.ts';
import { establishEvaluationEnvironment } from './evaluation/evaluation-environment-establishment.ts';
import { createRuntimeModuleResolver } from './runtime-module-resolution.ts';
import { extractTopLevelBindings, type BindingDescriptor } from './reachability/binding-extractor.ts';

type CodeResourceSource = SourcePreparation & {
    readonly resource: LinkedDiscoveredResource;
};

export type LoadedCodeResource = CodeResourceSource & {
    readonly bindings: readonly BindingDescriptor[];
};

type LoadedNonCodeResource = {
    readonly resource: LinkedBundleResource;
    readonly sourceFile: undefined;
};

export type LoadedResource = LoadedCodeResource | LoadedNonCodeResource;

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
