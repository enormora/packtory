import path from 'node:path';
import type { SourceFile } from 'ts-morph';
import {
    packageTypeForResolvedFilePath,
    resolveRuntimeModuleFilePath
} from '../dependency-scanner/typescript-module-resolution.ts';
import {
    indexArtifactReferences,
    type ArtifactModuleReference
} from '../dependency-scanner/artifact-module-reference.ts';
import { packageProjectOf } from './package-project.ts';

export type RuntimeModuleResolver = (
    moduleSpecifier: string,
    containingSourceFile: SourceFile
) => SourceFile | undefined;

export type RuntimeModuleOrigin = {
    readonly sourceFile: Readonly<SourceFile>;
    readonly inputFilePath: string;
    readonly moduleReferences: readonly ArtifactModuleReference[];
};

function isRuntimeModule(filePath: string, containingSourceFile: SourceFile): boolean {
    const extension = path.extname(filePath);
    if (extension === '.mjs') {
        return true;
    }
    return extension === '.js' &&
        packageTypeForResolvedFilePath({ filePath, containingSourceFile }) === 'module';
}

function resolveRuntimeModuleFrom(
    moduleSpecifier: string,
    containingSourceFile: SourceFile,
    containingFilePath: string
): SourceFile | undefined {
    const filePath = resolveRuntimeModuleFilePath({
        moduleSpecifier,
        containingSourceFile,
        containingFilePath
    });
    if (filePath === undefined || !isRuntimeModule(filePath, containingSourceFile)) {
        return undefined;
    }
    const containingProject = containingSourceFile.getProject();
    const packageProject = packageProjectOf(containingProject);
    return containingProject.getSourceFile(filePath) ?? packageProject.getSourceFile(filePath) ??
        packageProject.addSourceFileAtPathIfExists(filePath);
}

export function resolveRuntimeModule(
    moduleSpecifier: string,
    containingSourceFile: SourceFile
): SourceFile | undefined {
    return resolveRuntimeModuleFrom(moduleSpecifier, containingSourceFile, containingSourceFile.getFilePath());
}

export function createRuntimeModuleResolver(files: readonly RuntimeModuleOrigin[]): RuntimeModuleResolver {
    const origins = new Map(files.map(function (file) {
        return [ file.sourceFile, {
            inputFilePath: file.inputFilePath,
            referencesBySpecifier: indexArtifactReferences(file.moduleReferences)
        } ] as const;
    }));
    return function (moduleSpecifier, containingSourceFile) {
        const origin = origins.get(containingSourceFile);
        if (origin === undefined) {
            return resolveRuntimeModule(moduleSpecifier, containingSourceFile);
        }
        const reference = origin.referencesBySpecifier.get(moduleSpecifier);
        return reference?.type === 'external-package'
            ? resolveRuntimeModuleFrom(reference.sourceSpecifier, containingSourceFile, origin.inputFilePath)
            : undefined;
    };
}
