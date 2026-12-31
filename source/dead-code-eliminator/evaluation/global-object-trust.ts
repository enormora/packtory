import type { SourceFile } from 'ts-morph';
import type { AllocatedRecord } from './abstract-value.ts';
import { isHostObjectName, type GlobalObjectWriters } from './global-object.ts';
import type { GlobalPath } from './global-path.ts';
import { patchedGlobalPaths, patchedGlobalPathsInFunctions } from './intrinsic-integrity.ts';
import { isIntrinsicGlobalName } from './intrinsic-names.ts';
import { isPackageSource } from './package-export.ts';
import { packageRootOf } from './package-module-graph.ts';

function writesOnlyBuiltIns(path: GlobalPath): boolean {
    const [ name ] = path;
    return isIntrinsicGlobalName(name);
}

function writesHostObjectMember(path: GlobalPath, globalObject: AllocatedRecord): boolean {
    const [ owner, ...members ] = path;
    return members.length > 0 && isHostObjectName(owner) && globalObject.ownSlot(owner) === undefined;
}

export function globalObjectWriters(
    sources: readonly SourceFile[],
    globalObject: AllocatedRecord
): GlobalObjectWriters {
    function keepsPackageState(path: GlobalPath): boolean {
        return writesOnlyBuiltIns(path) || writesHostObjectMember(path, globalObject);
    }
    const projects = new Set(sources.map(function (source) {
        return source.getProject();
    }));
    const projectSources = Array.from(projects).flatMap(function (project) {
        return project.getSourceFiles();
    });
    const bundleWritesGlobals = projectSources.some(function (source) {
        return !isPackageSource(source) && !patchedGlobalPaths(source).every(keepsPackageState);
    });
    const packageRoots = projectSources
        .filter(function (source) {
            return isPackageSource(source) && !patchedGlobalPathsInFunctions(source).every(keepsPackageState);
        })
        .map(packageRootOf);
    return { bundleWritesGlobals, packageRoots: Array.from(new Set(packageRoots)) };
}
