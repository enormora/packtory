import type { WorkspaceSnapshot } from '../inspectors/inspect-workspace.ts';
import { compareWorkspaceImports, compareWorkspaceValues, type ComparisonRow } from './workspace-import-comparison.ts';

type Module = WorkspaceSnapshot['modules'][number];
type Namespace = 'types' | 'values';

function alphabetical(left: string, right: string): number {
    return left.localeCompare(right);
}

function exportState(module: Module | undefined, namespace: Namespace, name: string): string {
    if (module?.[namespace].includes(name) === true) {
        return 'exported';
    }
    return module?.complete === false ? 'unknown' : 'absent';
}

function moduleNames(module: Module | undefined, namespace: Namespace): readonly string[] {
    return module === undefined ? [] : module[namespace];
}

function resolutionState(module: Module | undefined): 'resolved' | 'unknown exports' {
    return module?.complete === false ? 'unknown exports' : 'resolved';
}

function compareNames(
    original: Module | undefined,
    emitted: Module | undefined,
    namespace: Namespace,
    specifier: string
): readonly ComparisonRow[] {
    const names = new Set([ ...moduleNames(original, namespace), ...moduleNames(emitted, namespace) ]);
    const label = `${specifier} ${namespace}`;
    const rows = Array.from(names).toSorted(alphabetical).map(function (name) {
        return compareWorkspaceValues(
            `${label}: ${name}`,
            exportState(original, namespace, name),
            exportState(emitted, namespace, name)
        );
    });
    const before = resolutionState(original);
    const after = resolutionState(emitted);
    if (before !== after) {
        return [ ...rows, { label, before, after, status: 'changed' } ];
    }
    if (before === 'unknown exports') {
        return [ ...rows, { label, before, after: before, status: 'unresolved' } ];
    }
    return rows;
}

function compareModules(before: WorkspaceSnapshot, after: WorkspaceSnapshot): readonly ComparisonRow[] {
    const originals = new Map(before.modules.map(function (module) {
        return [ module.specifier, module ];
    }));
    const emitted = new Map(after.modules.map(function (module) {
        return [ module.specifier, module ];
    }));
    const specifiers = new Set([ ...originals.keys(), ...emitted.keys() ]);
    return Array.from(specifiers).toSorted(alphabetical).flatMap(function (specifier) {
        return [
            ...compareNames(originals.get(specifier), emitted.get(specifier), 'values', specifier),
            ...compareNames(originals.get(specifier), emitted.get(specifier), 'types', specifier)
        ];
    });
}

function compareDependencies(before: WorkspaceSnapshot, after: WorkspaceSnapshot): readonly ComparisonRow[] {
    return ([ 'dependencies', 'peerDependencies' ] as const).flatMap(function (group) {
        const names = new Set([ ...Object.keys(before[group]), ...Object.keys(after[group]) ]);
        return Array.from(names).toSorted(alphabetical).map(function (name) {
            return compareWorkspaceValues(
                `${group}: ${name}`,
                before[group][name] ?? 'absent',
                after[group][name] ?? 'absent'
            );
        });
    });
}

export function compareWorkspace(before: WorkspaceSnapshot, after: WorkspaceSnapshot): readonly ComparisonRow[] {
    const surface = ([ 'exports', 'executables' ] as const)
        .filter(function (field) {
            return before[field] !== after[field];
        })
        .map(function (field) {
            return { label: field, before: before[field], after: after[field], status: 'changed' } as const;
        });
    return [
        ...surface,
        ...compareDependencies(before, after),
        ...compareModules(before, after),
        ...compareWorkspaceImports(before.imports, after.imports)
    ];
}
