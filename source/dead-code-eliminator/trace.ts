type EnabledDeadCodeEliminationTrace = {
    readonly collector: DeadCodeEliminationTraceCollector;
    readonly retention: SymbolRetentionTrace | undefined;
};

export type DeadCodeEliminationTrace = EnabledDeadCodeEliminationTrace | undefined;

type DeadCodeEliminationTraceCollector = {
    readonly record: (event: DeadCodeEliminationTraceEvent) => void;
};

type LocalSeedReasons = readonly ['entry-export', 'entry-export-declaration', 'impure-statement', 'module-evaluation'];
export type LocalSeedReason = LocalSeedReasons[number];

type CrossBundleSeedReasons = readonly [
    'default-import',
    'named-import',
    'named-reexport',
    'namespace-import',
    'namespace-reexport'
];
export type CrossBundleSeedReason = CrossBundleSeedReasons[number];

export const pruneKinds = {
    pairedMapOfPrunedResource: 'paired-map-of-pruned-resource',
    unreachableResource: 'unreachable-resource'
} as const;
export type PruneKind = typeof pruneKinds[keyof typeof pruneKinds];

type BindingRemovedTraceEvent = {
    readonly type: 'binding-removed';
    readonly bundleName: string;
    readonly bindingIdentifier: string;
    readonly inputFilePath: string;
};

type CrossBundleSeedTraceEvent = {
    readonly type: 'cross-bundle-seed-added';
    readonly bundleName: string;
    readonly bindingIdentifier: string;
    readonly sourceBundleName: string;
    readonly inputFilePath: string;
    readonly line: number;
    readonly moduleSpecifier: string;
    readonly reason: CrossBundleSeedReason;
};

type EdgeTraceEvent = {
    readonly type: 'edge-added';
    readonly bundleName: string;
    readonly fromBindingIdentifier: string;
    readonly toBindingIdentifier: string;
    readonly reason: 'identifier-reference';
};

type FilePrunedTraceEvent = {
    readonly type: 'file-pruned';
    readonly bundleName: string;
    readonly inputFilePath: string;
    readonly targetFilePath: string;
    readonly pruneKind: PruneKind;
};

type ImportBindingDroppedTraceEvent = {
    readonly type: 'import-repaired';
    readonly bundleName: string;
    readonly targetFilePath: string;
    readonly moduleSpecifier: string;
    readonly repairKind: 'binding-dropped';
    readonly bindingName: string;
};

type ImportStatementRepairedTraceEvent = {
    readonly type: 'import-repaired';
    readonly bundleName: string;
    readonly targetFilePath: string;
    readonly moduleSpecifier: string;
    readonly repairKind: 'converted-to-bare' | 'removed-declaration-file-import' | 'removed-type-only';
};

type LocalSeedTraceEvent = {
    readonly type: 'local-seed-added';
    readonly bundleName: string;
    readonly bindingIdentifier: string;
    readonly inputFilePath: string;
    readonly line: number;
    readonly reason: LocalSeedReason;
};

export type RetentionSeed = CrossBundleSeedTraceEvent | LocalSeedTraceEvent;

export type RetentionPass = {
    readonly recordReference: (source: string, target: string) => void;
    readonly complete: () => void;
};

export type SymbolRetentionTrace = {
    readonly recordSeed: (seed: RetentionSeed) => void;
    readonly beginPass: (bundleName: string, seeds: ReadonlySet<string>) => RetentionPass;
};

export function emitRetentionSeed(trace: EnabledDeadCodeEliminationTrace, seed: RetentionSeed): void {
    trace.retention?.recordSeed(seed);
    trace.collector.record(seed);
}

type DeadCodeEliminationTraceEvents = readonly [
    BindingRemovedTraceEvent,
    CrossBundleSeedTraceEvent,
    EdgeTraceEvent,
    FilePrunedTraceEvent,
    ImportBindingDroppedTraceEvent,
    ImportStatementRepairedTraceEvent,
    LocalSeedTraceEvent
];

type DeadCodeEliminationTraceEvent = DeadCodeEliminationTraceEvents[number];
