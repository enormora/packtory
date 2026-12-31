import path from 'node:path';
import type { SourceFile } from 'ts-morph';
import type { AnalyzedBundle, AnalyzedBundleResource } from '../analyzed-bundle.ts';
import { isDeclarationCodeTargetPath, type CodeTargetMode } from '../liveness/runtime-code.ts';
import { candidatesFor, declarationCandidates } from './target-candidates.ts';

export type IssueRecorder = {
    readonly add: (issue: string) => void;
};

export type IndexedResource = {
    readonly resource: AnalyzedBundleResource;
    readonly sourceFile: SourceFile | undefined;
};

export type ResolvedTarget = {
    readonly targetPath: string;
    readonly resource: IndexedResource;
};

export type BundleForOutputValidation = Pick<
    AnalyzedBundle,
    'contents' | 'externalDependencies' | 'linkedBundleDependencies' | 'name' | 'substitutedInputFilePathsByPackageName'
>;

export type BundleIndex = {
    readonly bundle: BundleForOutputValidation;
    readonly resourcesByTargetPath: ReadonlyMap<string, IndexedResource>;
};

export type ModuleCheck = {
    readonly issues: IssueRecorder;
    readonly index: BundleIndex;
    readonly mode: CodeTargetMode;
    readonly importerTargetPath: string;
};

export function normalizeTargetPath(targetFilePath: string): string {
    return path.posix.normalize(targetFilePath);
}

function isRelativeOrAbsoluteSpecifier(specifier: string): boolean {
    return specifier.startsWith('.') || path.posix.isAbsolute(specifier);
}

export function isPackageLikeSpecifier(specifier: string): boolean {
    return !isRelativeOrAbsoluteSpecifier(specifier);
}

function resolveTargetPath(importerTargetPath: string, specifier: string): string {
    if (path.posix.isAbsolute(specifier)) {
        return normalizeTargetPath(specifier.slice(1));
    }
    return normalizeTargetPath(path.posix.join(path.posix.dirname(importerTargetPath), specifier));
}

function isTargetAllowedInMode(mode: CodeTargetMode, targetPath: string): boolean {
    return mode === 'declaration' ? isDeclarationCodeTargetPath(targetPath) : !isDeclarationCodeTargetPath(targetPath);
}

export function resolveLocalTarget(context: ModuleCheck, specifier: string): ResolvedTarget | undefined {
    const targetPath = resolveTargetPath(context.importerTargetPath, specifier);
    for (const candidate of candidatesFor(context.mode, targetPath)) {
        const resource = context.index.resourcesByTargetPath.get(candidate);
        if (resource !== undefined && isTargetAllowedInMode(context.mode, candidate)) {
            return { targetPath: candidate, resource };
        }
    }
    return undefined;
}

function runtimeDeclarationOnlyCandidates(context: ModuleCheck, specifier: string): readonly string[] {
    const targetPath = resolveTargetPath(context.importerTargetPath, specifier);
    return declarationCandidates(targetPath).filter(function (candidate) {
        return context.index.resourcesByTargetPath.has(candidate) && isDeclarationCodeTargetPath(candidate);
    });
}

function genericMissingTargetIssue(context: ModuleCheck, specifier: string): string {
    return [
        `${context.index.bundle.name}: ${context.importerTargetPath} imports ${specifier} in ${context.mode} mode,`,
        'but no emitted target remains'
    ]
        .join(' ');
}

function missingTargetIssue(context: ModuleCheck, specifier: string): string {
    const declarationOnly = runtimeDeclarationOnlyCandidates(context, specifier);
    return declarationOnly.length === 0
        ? genericMissingTargetIssue(context, specifier)
        : [
            `${context.index.bundle.name}: ${context.importerTargetPath} imports ${specifier} in runtime mode,`,
            `but only declaration targets remain: ${declarationOnly.join(', ')}`
        ]
            .join(' ');
}

export function checkTargetExists(context: ModuleCheck, specifier: string): ResolvedTarget | undefined {
    const target = resolveLocalTarget(context, specifier);
    if (target === undefined) {
        context.issues.add(missingTargetIssue(context, specifier));
    }
    return target;
}
