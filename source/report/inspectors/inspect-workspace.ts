import type { Project } from 'ts-morph';
import { isCodeFile } from '../../common/code-files.ts';
import type { ResolvedBundle, RootFileDescription } from '../../resource-resolver/resolved-bundle.ts';
import { indexBoundPublicModules } from '../../package-surface/package-surface-index.ts';
import { buildExecutableField } from '../../package-surface/executable-field.ts';
import { buildExportsField } from '../../package-surface/export-map.ts';
import { packageRoots, type PublicModuleSurface } from '../../package-surface/manifest-surface.ts';
import {
    declarationCompanionCandidates,
    isDeclarationCompanionFilePath
} from '../../common/declaration-companion-paths.ts';
import { inspectWorkspaceImports, type WorkspaceBundle, type WorkspaceImport } from './workspace-imports.ts';
import { inspectModuleSymbols } from './workspace-symbols.ts';

type SnapshotBundle = Pick<ResolvedBundle, 'name'> & WorkspaceBundle & {
    readonly roots: Readonly<Record<string, RootFileDescription>>;
};
export type ResolvedWorkspaceBundle =
    Pick<ResolvedBundle, 'exportPackageManifest' | 'name' | 'rootLayout'> &
    WorkspaceBundle;
type Dependencies = Readonly<Record<string, string>>;
export type WorkspaceSnapshot = {
    readonly imports: readonly WorkspaceImport[];
    readonly files: readonly { readonly sourcePath: string; readonly path: string; readonly sizeBytes: number; }[];
    readonly modules: readonly {
        readonly specifier: string;
        readonly values: readonly string[];
        readonly types: readonly string[];
        readonly complete: boolean;
    }[];
    readonly dependencies: Dependencies;
    readonly peerDependencies: Dependencies;
    readonly exports: string;
    readonly executables: string;
};

export type WorkspaceDependencies = {
    readonly dependencies: Dependencies | undefined;
    readonly peerDependencies: Dependencies | undefined;
};

type WorkspaceManifest = Pick<WorkspaceSnapshot, 'executables' | 'exports'> & WorkspaceDependencies & {
    readonly surface: PublicModuleSurface;
};

export type WorkspaceInspector = (bundle: SnapshotBundle, manifest: WorkspaceManifest) => WorkspaceSnapshot;
type CreateProject = () => Project;

export function resolveWorkspaceManifest(
    bundle: ResolvedWorkspaceBundle,
    dependencies: WorkspaceDependencies
): WorkspaceManifest {
    const { manifestSurface: surface, roots } = packageRoots(bundle.rootLayout);
    const entryBundle = { ...bundle, roots };
    return {
        ...dependencies,
        surface,
        exports: JSON.stringify(buildExportsField(entryBundle, surface, new Set())),
        executables: JSON.stringify(buildExecutableField(entryBundle, surface) ?? {})
    };
}

function projectForBundle(bundle: SnapshotBundle, declarations: boolean, createProject: CreateProject): Project {
    const project = createProject();
    for (const resource of bundle.contents) {
        const file = resource.fileDescription;
        if (isCodeFile(file.targetFilePath) && isDeclarationCompanionFilePath(file.targetFilePath) === declarations) {
            project.createSourceFile(file.targetFilePath, file.content);
        }
    }
    return project;
}

function inspectModules(
    bundle: SnapshotBundle,
    surface: PublicModuleSurface,
    createProject: CreateProject
): WorkspaceSnapshot['modules'] {
    const runtime = projectForBundle(bundle, false, createProject);
    const declarations = projectForBundle(bundle, true, createProject);
    return Array.from(
        indexBoundPublicModules(bundle, surface).inputFilePathBySpecifier,
        function ([ specifier, inputPath ]) {
            const resource = bundle.contents.find(function (entry) {
                return entry.fileDescription.inputFilePath === inputPath;
            });
            if (resource === undefined) {
                return { specifier, values: [], types: [], complete: false };
            }
            const target = resource.fileDescription.targetFilePath;
            const declarationPath = declarationCompanionCandidates(target).find(function (candidate) {
                return declarations.getSourceFile(candidate) !== undefined;
            });
            const values = inspectModuleSymbols(runtime.getSourceFile(target));
            const types = inspectModuleSymbols(declarations.getSourceFile(declarationPath ?? target));
            return {
                specifier,
                values: values.values,
                types: types.types,
                complete: values.complete && (declarationPath === undefined || types.complete)
            };
        }
    );
}

export function createWorkspaceInspector(createProject: CreateProject): WorkspaceInspector {
    return function inspectWorkspace(bundle, manifest) {
        return {
            files: bundle
                .contents
                .filter(function (resource) {
                    return resource.isGeneratedManifest !== true;
                })
                .map(function (resource) {
                    const file = resource.fileDescription;
                    return {
                        sourcePath: file.inputFilePath,
                        path: file.targetFilePath,
                        sizeBytes: Buffer.byteLength(file.content)
                    };
                }),
            modules: inspectModules(bundle, manifest.surface, createProject),
            imports: inspectWorkspaceImports(bundle),
            dependencies: manifest.dependencies ?? {},
            peerDependencies: manifest.peerDependencies ?? {},
            exports: manifest.exports,
            executables: manifest.executables
        };
    };
}
