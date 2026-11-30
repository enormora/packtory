import type { SourceFile } from 'ts-morph';
import type { ArtifactModuleReference } from '../../dependency-scanner/artifact-module-reference.ts';
import { createModuleExportIndex, type ModuleExportIndex } from './module-export-index.ts';
import { readModuleExportModel } from './module-export-model.ts';
import type { ExportTargetResolver } from './module-export-resolver.ts';

export type PreparedModule = {
    readonly sourceFile: SourceFile;
    readonly targetFilePath: string;
    readonly moduleReferences: readonly ArtifactModuleReference[];
};

export type PreparedModuleGraph = {
    readonly index: ModuleExportIndex;
    readonly resolveModule: ExportTargetResolver;
};

function bindLocalModules(
    references: PreparedModule['moduleReferences'],
    byTarget: ReadonlyMap<string, SourceFile>
): ReadonlyMap<string, SourceFile | undefined> {
    const localModules = new Map<string, SourceFile | undefined>();
    for (const reference of references) {
        const { emittedSpecifier } = reference;
        if (!localModules.has(emittedSpecifier)) {
            localModules.set(
                emittedSpecifier,
                reference.type === 'local-code' ? byTarget.get(reference.targetFilePath) : undefined
            );
        }
    }
    return localModules;
}

export function createPreparedModuleGraph(files: readonly PreparedModule[]): PreparedModuleGraph {
    const byTarget = new Map(files.map(function (file) {
        return [ file.targetFilePath, file.sourceFile ];
    }));
    const modulesBySource = new Map(files.map(function (file) {
        return [ file.sourceFile, bindLocalModules(file.moduleReferences, byTarget) ];
    }));
    const resolveModule: ExportTargetResolver = function (source, specifier) {
        return modulesBySource.get(source)?.get(specifier);
    };
    return {
        index: createModuleExportIndex(
            files.map(function (file) {
                return readModuleExportModel(file.sourceFile);
            }),
            resolveModule
        ),
        resolveModule
    };
}
