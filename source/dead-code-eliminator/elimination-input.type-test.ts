import { expect, test } from 'tstyche';
import { mapDependencyGenerations, type NonEmptyDependencyGenerations } from '../directed-graph/graph.ts';
import type { DeadCodeEliminator, EliminationInput } from './analyzed-bundle.ts';
import type { CrossBundleSeedStore } from './cross-bundle/seed-store.ts';
import type { ReachabilityIndex } from './reachability/reachability.ts';

test('reachability receives prepared entry point paths', function () {
    expect<EliminationInput>().type.not.toBeAssignableFrom<{
        readonly bundle: EliminationInput['bundle'];
        readonly deadCodeElimination: EliminationInput['deadCodeElimination'];
    }>();
});

test('prepared elimination always has an explicit import trust list', function () {
    expect<EliminationInput['deadCodeElimination']>().type.not.toBeAssignableFrom<{ readonly enabled: true; }>();
});

test('shared analysis accepts and returns non-empty dependency generations', function () {
    type Analyze = DeadCodeEliminator['eliminateGenerations'];
    expect<Parameters<Analyze>[0]>().type.not.toBeAssignableFrom<readonly [readonly []]>();
    expect<Awaited<ReturnType<Analyze>>>().type.not.toBeAssignableFrom<readonly [readonly []]>();
});

test('mapping preserves the first generation and its first entry', function () {
    expect(mapDependencyGenerations([ [ 1 ] ], String)).type.toBe<NonEmptyDependencyGenerations<string>>();
});

test('external reachability seeds require a first binding', function () {
    expect<Parameters<CrossBundleSeedStore['register']>>().type.not.toBeAssignableFrom<[bundleName: string]>();
    expect<Parameters<ReachabilityIndex['resolveWith']>[0]>().type.not.toBeAssignableFrom<ReadonlySet<string>>();
});
