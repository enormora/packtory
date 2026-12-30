import type { SourceFile, ts } from 'ts-morph';

export type SyntaxAnalysisResults<Value> = WeakMap<ts.SourceFile, { readonly value: Value; }>;

export function readSyntaxAnalysis<Value>(
    source: SourceFile,
    analyze: (source: SourceFile) => Value,
    results: SyntaxAnalysisResults<Value>
): Value {
    const snapshot = source.compilerNode;
    const previous = results.get(snapshot);
    if (previous !== undefined) {
        return previous.value;
    }
    const value = analyze(source);
    results.set(snapshot, { value });
    return value;
}

export function createSyntaxAnalysis<Value>(
    analyze: (source: SourceFile) => Value
): (source: SourceFile) => Value {
    const results: SyntaxAnalysisResults<Value> = new WeakMap();
    return function (source) {
        return readSyntaxAnalysis(source, analyze, results);
    };
}
