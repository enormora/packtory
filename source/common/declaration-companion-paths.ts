import { map } from 'remeda';
import { match } from 'ts-pattern';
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

type DeclarationCompanionRule = {
    readonly declarationExtensions: readonly [DeclarationExtension, ...(readonly DeclarationExtension[])];
    readonly javaScriptExtension: JavaScriptExtension;
};

const declarationCompanionRules: NonEmptyTuple<DeclarationCompanionRule> = [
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

export function sourceDeclarationCandidates(filePath: string): readonly DeclarationCompanionPath[] {
    if (isDeclarationCompanionFilePath(filePath)) {
        return [];
    }
    const extension = filePath.slice(filePath.lastIndexOf('.'));
    const pathWithoutExtension = filePath.slice(0, -extension.length);
    return match(extension)
        .with('.mts', function (): readonly DeclarationCompanionPath[] {
            return [ `${pathWithoutExtension}.d.mts`, `${pathWithoutExtension}.d.ts` ];
        })
        .with('.cts', function (): readonly DeclarationCompanionPath[] {
            return [ `${pathWithoutExtension}.d.cts`, `${pathWithoutExtension}.d.ts` ];
        })
        .with('.tsx', '.ts', function (): readonly DeclarationCompanionPath[] {
            return [ `${pathWithoutExtension}.d.ts` ];
        })
        .otherwise(function () {
            return [];
        });
}
