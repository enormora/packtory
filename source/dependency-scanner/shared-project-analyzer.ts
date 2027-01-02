import type { FileSystemHost, Project } from 'ts-morph';
import { computeOnce } from '../common/compute-once.ts';
import { valueFingerprint } from '../common/value-fingerprint.ts';
import { observeCompilerInputs, type CompilerInputObservation } from './compiler-inputs.ts';
import type { CompilerInputValidator } from './compiler-input-validator.ts';
import { createFileSystemAdapters } from './typescript-file-host.ts';
import {
    createTypescriptProjectAnalyzer,
    type TypescriptProject,
    type TypescriptProjectAnalyzerDependencies
} from './typescript-project-analyzer.ts';
import type { AnalyzationOptions } from './typescript-compiler-options.ts';

type ProjectRequest = {
    readonly folder: string;
    readonly options: AnalyzationOptions;
    readonly currentDirectory: string;
};
type SharedProject = {
    readonly identity: string;
    readonly project: TypescriptProject;
    readonly inputs: CompilerInputObservation;
};
const maximumRetainedProjects = 2;
type SharedProjectDependencies = {
    readonly inputValidator: CompilerInputValidator;
    readonly fileSystemHost: FileSystemHost;
    readonly Project: typeof Project;
    readonly getReferencedModules: TypescriptProjectAnalyzerDependencies['getReferencedModules'];
};
type SharedProjectAnalyzer = {
    readonly analyzeProject: (folder: string, options: AnalyzationOptions) => Promise<TypescriptProject>;
};

function createSharedProject(dependencies: SharedProjectDependencies, request: ProjectRequest): SharedProject {
    const { Project, getReferencedModules } = dependencies;
    const inputs = observeCompilerInputs(dependencies.fileSystemHost);
    const analyzer = createTypescriptProjectAnalyzer({
        createProject(options) {
            return new Project(options);
        },
        getReferencedModules,
        fileSystemAdapters: createFileSystemAdapters({ fileSystemHost: inputs.fileSystemHost })
    });
    const original = analyzer.analyzeProject(request.folder, request.options);
    const references = new Map<string, ReturnType<TypescriptProject['getReferencedModules']>>();
    return {
        identity: valueFingerprint(request),
        inputs,
        project: {
            ...original,
            getReferencedModules(filePath) {
                return computeOnce(references, filePath, function () {
                    return original.getReferencedModules(filePath);
                });
            }
        }
    };
}

export function createSharedProjectAnalyzer(dependencies: SharedProjectDependencies): SharedProjectAnalyzer {
    const projects = new Map<string, SharedProject>();
    async function isCurrent(project: SharedProject): Promise<boolean> {
        const snapshot = project.inputs.snapshot();
        return snapshot !== null && await dependencies.inputValidator.isCurrent(snapshot);
    }
    function retain(project: SharedProject): void {
        projects.set(project.identity, project);
        for (const identity of projects.keys()) {
            if (projects.size <= maximumRetainedProjects) {
                break;
            }
            projects.delete(identity);
        }
    }
    return {
        async analyzeProject(folder, options) {
            const request = {
                folder,
                options: structuredClone(options),
                currentDirectory: dependencies.fileSystemHost.getCurrentDirectory()
            };
            const identity = valueFingerprint(request);
            const existing = projects.get(identity);
            if (existing !== undefined && await isCurrent(existing)) {
                return existing.project;
            }
            const created = createSharedProject(dependencies, request);
            retain(created);
            return created.project;
        }
    };
}
