import { parseSync } from 'oxc-parser';
import { ts, type SourceFile } from 'ts-morph';
import { readSyntaxAnalysis, type SyntaxAnalysisResults } from '../source-transformation/syntax-analysis.ts';

function requiresBothSourceModes(source: SourceFile): boolean {
    const filePath = source.getFilePath();
    return !ts.isExternalModule(source.compilerNode) && !filePath.endsWith('.cjs') && !filePath.endsWith('.cts') &&
        !filePath.endsWith('.mjs') && !filePath.endsWith('.mts');
}

function checkRuntimeSource(source: SourceFile): boolean {
    const sourceModes = requiresBothSourceModes(source) ? [ 'module', 'commonjs' ] as const : [ undefined ];
    return sourceModes.every(function (sourceType) {
        // eslint-disable-next-line node/no-sync -- Oxc recommends synchronous CPU-only parsing: https://oxc.rs/docs/guide/usage/parser
        return parseSync(source.getFilePath(), source.getFullText(), {
            sourceType,
            showSemanticErrors: true
        })
            .errors
            .length === 0;
    });
}

const runtimeSourceIsValidResults: SyntaxAnalysisResults<boolean> = new WeakMap();

export function runtimeSourceIsValid(source: SourceFile): boolean {
    return readSyntaxAnalysis(source, checkRuntimeSource, runtimeSourceIsValidResults);
}
