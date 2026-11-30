import type { WorkspaceImport } from '../inspectors/workspace-imports.ts';

type ComparisonValues = {
    readonly label: string;
    readonly before: string;
    readonly after: string;
};

type ResolvedComparisonRow = ComparisonValues & { readonly status: 'changed' | 'unchanged'; };
type UnresolvedComparisonRow = {
    readonly label: string;
    readonly before: 'unknown exports';
    readonly after: 'unknown exports';
    readonly status: 'unresolved';
};

export type ComparisonRow = ResolvedComparisonRow | UnresolvedComparisonRow;

export function compareWorkspaceValues(label: string, before: string, after: string): ResolvedComparisonRow {
    return { label, before, after, status: before === after ? 'unchanged' : 'changed' };
}

function describeImports(imports: readonly WorkspaceImport[], packageName: string, emitted: boolean): string {
    const references = imports.filter(function (reference) {
        return reference.packageName === packageName;
    });
    const descriptions = references.map(function (reference) {
        const specifier = emitted ? reference.emittedSpecifier : reference.sourceSpecifier;
        return `${reference.sourcePath}: ${specifier}`;
    });
    const sorted = Array.from(new Set(descriptions)).toSorted(function (left, right) {
        return left.localeCompare(right);
    });
    return sorted.length === 0 ? 'no retained import' : sorted.join(', ');
}

export function compareWorkspaceImports(
    before: readonly WorkspaceImport[],
    after: readonly WorkspaceImport[]
): readonly ComparisonRow[] {
    const names = new Set([ ...before, ...after ].map(function (reference) {
        return reference.packageName;
    }));
    return Array
        .from(names)
        .toSorted(function (left, right) {
            return left.localeCompare(right);
        })
        .map(function (name) {
            return compareWorkspaceValues(
                `${name} imports`,
                describeImports(before, name, false),
                describeImports(after, name, true)
            );
        });
}
