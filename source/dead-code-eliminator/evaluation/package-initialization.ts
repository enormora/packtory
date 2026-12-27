import type { SourceFile } from 'ts-morph';
import { createSyntaxAnalysis } from '../../source-transformation/syntax-analysis.ts';
import type { RuntimeModuleResolver } from '../runtime-module-resolution.ts';
import type { AllocatedRecord, Allocation, LocalScope } from './abstract-value.ts';
import { createOrdinaryRecord } from './object-model.ts';
import { globalObjectRoot, type StateRoot } from './global-object.ts';
import { createLocalScope } from './evaluation-context.ts';
import {
    initializeModuleScope,
    type ModuleEvaluation,
    type ModuleInitializationState
} from './package-module-initialization.ts';
import { packageRootOf, resolvedDependencies, staticDependencies } from './package-module-graph.ts';
import { createStateJournal } from './state-journal.ts';

type ModuleEvaluations = (source: SourceFile) => ModuleEvaluation;

type PackageScopes = (source: SourceFile, moduleEvaluation: ModuleEvaluations) => LocalScope;

export type PackageState = {
    readonly scopeOf: PackageScopes;
    readonly globalObject: AllocatedRecord;
    readonly rootOf: (allocation: Allocation) => StateRoot | undefined;
};

function createRootState(roots: WeakMap<Allocation, StateRoot>, root: string): ModuleInitializationState {
    let current: Allocation = {};
    roots.set(current, root);
    return {
        allocation() {
            return current;
        },
        journal: createStateJournal(),
        trusts(allocation) {
            return roots.has(allocation);
        },
        fail() {
            roots.delete(current);
            current = {};
        }
    };
}

function readBundlePackageEntries(
    sources: readonly SourceFile[],
    resolve: RuntimeModuleResolver
): (root: string) => readonly SourceFile[] {
    const entriesByRoot = createSyntaxAnalysis(function (source) {
        return Map.groupBy(resolvedDependencies(source, resolve), packageRootOf);
    }, new WeakMap());
    return function (root) {
        return sources.flatMap(function (source) {
            return entriesByRoot(source).get(root) ?? [];
        });
    };
}

type PackageInitialization = {
    readonly entriesForRoot: (root: string) => readonly SourceFile[];
    readonly globalObject: AllocatedRecord;
    readonly roots: WeakMap<Allocation, StateRoot>;
    readonly defineScope: (source: SourceFile, scope: LocalScope) => void;
};

function initializeRoot(
    initialization: PackageInitialization,
    root: string,
    start: SourceFile,
    moduleEvaluation: ModuleEvaluations
): void {
    const state = createRootState(initialization.roots, root);
    const visited = new Set<SourceFile>();
    function visit(module: SourceFile): void {
        if (visited.has(module)) {
            return;
        }
        visited.add(module);
        for (const dependency of staticDependencies(module)) {
            if (packageRootOf(dependency) === root) {
                visit(dependency);
            }
        }
        initialization.defineScope(module, initializeModuleScope(module, moduleEvaluation(module), state));
    }
    const entries = initialization.entriesForRoot(root);
    for (const entry of [ ...entries, start ]) {
        visit(entry);
    }
    state.journal.commit(initialization.globalObject);
    if (!state.journal.isRestored()) {
        state.fail();
    }
}

export function createPackageState(bundleSources: readonly SourceFile[], resolve: RuntimeModuleResolver): PackageState {
    const scopes = new Map<SourceFile, LocalScope>();
    const initializedRoots = new Set<string>();
    const roots = new WeakMap<Allocation, StateRoot>();
    const globalAllocation: Allocation = {};
    roots.set(globalAllocation, globalObjectRoot);
    const globalObject = createOrdinaryRecord(globalAllocation, 'global');
    const initialization: PackageInitialization = {
        entriesForRoot: readBundlePackageEntries(bundleSources, resolve),
        globalObject,
        roots,
        defineScope(source, scope) {
            scopes.set(source, scope);
        }
    };
    const scopeOf: PackageScopes = function (source, moduleEvaluation) {
        const root = packageRootOf(source);
        if (!initializedRoots.has(root)) {
            initializedRoots.add(root);
            initializeRoot(initialization, root, source, moduleEvaluation);
        }
        return scopes.get(source) ?? createLocalScope(new Map());
    };
    return {
        scopeOf,
        globalObject,
        rootOf(allocation) {
            return roots.get(allocation);
        }
    };
}
