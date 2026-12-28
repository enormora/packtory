import type { SourceFile } from 'ts-morph';
import type { GlobalObjectWriters } from './global-object.ts';
import type { GlobalPath } from './global-path.ts';
import { patchedGlobalPaths, patchedGlobalPathsInFunctions } from './intrinsic-integrity.ts';
import { isIntrinsicGlobalName } from './intrinsic-value.ts';
import { isPackageSource } from './package-export.ts';
import { packageRootOf } from './package-module-graph.ts';

function writesOnlyBuiltIns(path: GlobalPath): boolean {
    const [ name ] = path;
    return isIntrinsicGlobalName(name);
}

export function globalObjectWriters(sources: readonly SourceFile[]): GlobalObjectWriters {
    const projects = new Set(sources.map(function (source) {
        return source.getProject();
    }));
    const projectSources = Array.from(projects).flatMap(function (project) {
        return project.getSourceFiles();
    });
    const bundleWritesGlobals = projectSources.some(function (source) {
        return !isPackageSource(source) && !patchedGlobalPaths(source).every(writesOnlyBuiltIns);
    });
    const packageRoots = projectSources
        .filter(function (source) {
            return isPackageSource(source) && !patchedGlobalPathsInFunctions(source).every(writesOnlyBuiltIns);
        })
        .map(packageRootOf);
    return { bundleWritesGlobals, packageRoots: Array.from(new Set(packageRoots)) };
}
