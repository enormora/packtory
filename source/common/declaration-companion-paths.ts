import { map } from 'remeda';

const declarationCompanionExtensions = [ '.d.cts', '.d.mts', '.d.ts' ] as const;

type DeclarationExtension = (typeof declarationCompanionExtensions)[number];

export type DeclarationCompanionPath = `${string}${DeclarationExtension}`;

export type DeclarationCompanionCandidates = readonly [
    DeclarationCompanionPath,
    ...(readonly DeclarationCompanionPath[])
];

export type DeclarationPromotions = readonly [
    DeclarationCompanionCandidates,
    ...(readonly DeclarationCompanionCandidates[])
];

type DeclarationCompanionRule = {
    readonly declarationExtensions: readonly [DeclarationExtension, ...(readonly DeclarationExtension[])];
    readonly javaScriptExtension: string;
};

const declarationCompanionRules: readonly DeclarationCompanionRule[] = [
    { declarationExtensions: [ '.d.mts', '.d.ts' ], javaScriptExtension: '.mjs' },
    { declarationExtensions: [ '.d.cts', '.d.ts' ], javaScriptExtension: '.cjs' },
    { declarationExtensions: [ '.d.ts' ], javaScriptExtension: '.js' }
];

export function findDeclarationCompanionCandidates(filePath: string): DeclarationCompanionCandidates | undefined {
    const rule = declarationCompanionRules.find(function (candidate) {
        return filePath.endsWith(candidate.javaScriptExtension);
    });
    if (rule === undefined) {
        return undefined;
    }

    const pathWithoutExtension = filePath.slice(0, -rule.javaScriptExtension.length);
    return map(rule.declarationExtensions, function (declarationExtension): DeclarationCompanionPath {
        return `${pathWithoutExtension}${declarationExtension}`;
    });
}

export function declarationCompanionCandidates(filePath: string): readonly DeclarationCompanionPath[] {
    return findDeclarationCompanionCandidates(filePath) ?? [];
}

export function isDeclarationCompanionFilePath(filePath: string): filePath is DeclarationCompanionPath {
    return declarationCompanionExtensions.some(function (extension) {
        return filePath.endsWith(extension);
    });
}
