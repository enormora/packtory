import type { Project, ProjectOptions, SourceFile } from 'ts-morph';
import { isDeclarationCompanionFilePath } from '../common/declaration-companion-paths.ts';
import { packageManifestPathIn } from '../common/package-layout.ts';
import type { ModuleReference } from './source-file-references.ts';
import { analyzationOptionsToCompilerOptions, type AnalyzationOptions } from './typescript-compiler-options.ts';
import type { FileSystemAdapters } from './typescript-file-host.ts';

export type TypescriptProjectAnalyzerDependencies = {
    readonly createProject: (options: Readonly<ProjectOptions>) => Project;
    readonly fileSystemAdapters: FileSystemAdapters;
    readonly getReferencedModules: (
        sourceFile: Readonly<SourceFile>,
        packageManifestPath: string
    ) => readonly Readonly<ModuleReference>[];
};

export type TypescriptProject = {
    includeEntryFiles: (entryFilePaths: readonly string[]) => void;
    getReferencedModules: (containingInputFilePath: string) => readonly Readonly<ModuleReference>[];
    getProject: () => Project;
};

export type TypescriptProjectAnalyzer = {
    analyzeProject: (folder: string, options: AnalyzationOptions) => TypescriptProject;
};

export function createTypescriptProjectAnalyzer(
    dependencies: TypescriptProjectAnalyzerDependencies
): TypescriptProjectAnalyzer {
    const { createProject, fileSystemAdapters, getReferencedModules } = dependencies;

    return {
        analyzeProject(folder, options) {
            const packageManifestPath = packageManifestPathIn(folder);
            const project = createProject({
                compilerOptions: analyzationOptionsToCompilerOptions(options),
                fileSystem: fileSystemAdapters.withVirtualPackageManifest(
                    options.resolveDeclarationFiles
                        ? fileSystemAdapters.fileSystemHostWithoutFilter
                        : fileSystemAdapters.fileSystemHostFilteringDeclarationFiles,
                    folder,
                    options.mainPackageManifest
                )
            });

            function referencesForFile(containingInputFilePath: string): readonly Readonly<ModuleReference>[] {
                const currentSourceFile = project.getSourceFile(containingInputFilePath) ??
                    project.addSourceFileAtPathIfExists(containingInputFilePath);
                return currentSourceFile === undefined
                    ? []
                    : getReferencedModules(currentSourceFile, packageManifestPath);
            }

            return {
                includeEntryFiles(entryFilePaths) {
                    for (const entryFilePath of entryFilePaths) {
                        project.addSourceFileAtPathIfExists(entryFilePath);
                    }
                },
                getReferencedModules: options.resolveDeclarationFiles
                    ? function (containingInputFilePath) {
                        return isDeclarationCompanionFilePath(containingInputFilePath)
                            ? referencesForFile(containingInputFilePath)
                            : [];
                    }
                    : referencesForFile,

                getProject() {
                    return project;
                }
            };
        }
    };
}
