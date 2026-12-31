import { map } from 'remeda';
import type { NonEmptyTuple } from 'type-fest';

const declarationCompanionExtensions = [ '.d.cts', '.d.mts', '.d.ts' ] as const;

type DeclarationExtension = typeof declarationCompanionExtensions[number];

export type DeclarationCompanionPath = `${string}${DeclarationExtension}`;

export type DeclarationCompanionCandidates = readonly [
    DeclarationCompanionPath,
    ...(readonly DeclarationCompanionPath[])
];

export type DeclarationPromotions = readonly [
    DeclarationCompanionCandidates,
    ...(readonly DeclarationCompanionCandidates[])
];

type JavaScriptExtension = `.${'' | 'c' | 'm'}js`;
type TypeScriptExtension = '.tsx' | `.${'' | 'c' | 'm'}ts`;

type DeclarationCompanionRule = {
    readonly declarationExtensions: readonly [DeclarationExtension, ...(readonly DeclarationExtension[])];
    readonly javaScriptExtension: JavaScriptExtension;
    readonly typeScriptExtensions: readonly TypeScriptExtension[];
};

const declarationCompanionRules: NonEmptyTuple<DeclarationCompanionRule> = [
    { declarationExtensions: [ '.d.mts', '.d.ts' ], javaScriptExtension: '.mjs', typeScriptExtensions: [ '.mts' ] },
    { declarationExtensions: [ '.d.cts', '.d.ts' ], javaScriptExtension: '.cjs', typeScriptExtensions: [ '.cts' ] },
    { declarationExtensions: [ '.d.ts' ], javaScriptExtension: '.js', typeScriptExtensions: [ '.ts', '.tsx' ] }
];

function companionPaths(
    filePath: string,
    extension: JavaScriptExtension | TypeScriptExtension,
    rule: DeclarationCompanionRule
): DeclarationCompanionCandidates {
    const pathWithoutExtension = filePath.slice(0, -extension.length);
    return map(rule.declarationExtensions, function (declarationExtension): DeclarationCompanionPath {
        return `${pathWithoutExtension}${declarationExtension}`;
    });
}

export function findDeclarationCompanionCandidates(filePath: string): DeclarationCompanionCandidates | undefined {
    const rule = declarationCompanionRules.find(function (candidate) {
        return filePath.endsWith(candidate.javaScriptExtension);
    });
    if (rule === undefined) {
        return undefined;
    }

    return companionPaths(filePath, rule.javaScriptExtension, rule);
}

export function declarationCompanionCandidates(filePath: string): readonly DeclarationCompanionPath[] {
    return findDeclarationCompanionCandidates(filePath) ?? [];
}

export function isDeclarationCompanionFilePath(filePath: string): filePath is DeclarationCompanionPath {
    return declarationCompanionExtensions.some(function (extension) {
        return filePath.endsWith(extension);
    });
}

export function sourceDeclarationCandidates(filePath: string): readonly DeclarationCompanionPath[] {
    if (isDeclarationCompanionFilePath(filePath)) {
        return [];
    }
    return declarationCompanionRules.flatMap(function (rule) {
        const extension = rule.typeScriptExtensions.find(function (candidate) {
            return filePath.endsWith(candidate);
        });
        return extension === undefined ? [] : companionPaths(filePath, extension, rule);
    });
}
