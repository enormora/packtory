import type { Except } from 'type-fest';
import type { PureImportTrust } from '../configuration/dead-code-elimination-settings.ts';
import type { NonEmptyDependencyGenerations } from '../directed-graph/graph.ts';
import type { LinkedBundle, LinkedBundleResource } from '../linker/linked-bundle.ts';
import type { TextTransformMap } from '../source-transformation/text-edits.ts';
import type { CrossBundleSeedReason, LocalSeedReason } from './trace.ts';

type SideEffectStatement = {
    readonly line: number;
    readonly kind: string;
};

export type FileAnalysis = {
    readonly survivingBindings: ReadonlySet<string>;
    readonly sideEffectStatements: readonly SideEffectStatement[];
    readonly sideEffectImports: ReadonlySet<string>;
};

export type AnalyzedBundleResource = LinkedBundleResource & {
    readonly analysis: FileAnalysis;
};

export type AnalyzedResourceOutput = {
    readonly resource: AnalyzedBundleResource;
    readonly transforms: readonly TextTransformMap[];
};

export type AnalyzedBundle = Except<LinkedBundle, 'contents'> & {
    readonly contents: readonly AnalyzedBundleResource[];
    readonly sideEffectsField: readonly string[] | false | undefined;
};

export type EliminationInput = {
    readonly bundle: LinkedBundle;
    readonly entryPointFilePaths: ReadonlySet<string>;
    readonly deadCodeElimination: {
        readonly enabled: boolean;
        readonly pureImports: readonly PureImportTrust[];
    };
};

export type EliminateBundle = (input: EliminationInput) => Promise<AnalyzedBundle>;

export type BundleAnalysis<TInput extends EliminationInput> = {
    readonly input: TInput;
    readonly bundle: AnalyzedBundle;
};

export type DeadCodeEliminator = {
    readonly eliminateGenerations: <TInput extends EliminationInput>(
        generations: NonEmptyDependencyGenerations<TInput>
    ) => Promise<NonEmptyDependencyGenerations<BundleAnalysis<TInput>>>;
    readonly eliminateEmptySchedule: () => readonly [];
};

export function createEmptyFileAnalysis(): FileAnalysis {
    return {
        survivingBindings: new Set<string>(),
        sideEffectStatements: [],
        sideEffectImports: new Set<string>()
    };
}

type LocalSymbolSeed = {
    readonly binding: string;
    readonly reason: LocalSeedReason;
    readonly consumerPackage: undefined;
};

type CrossBundleSymbolSeed = {
    readonly binding: string;
    readonly reason: CrossBundleSeedReason;
    readonly consumerPackage: string;
};

type SymbolReferenceStep = {
    readonly binding: string;
    readonly reason: 'identifier-reference';
    readonly consumerPackage: undefined;
};

export type SymbolSeedStep = CrossBundleSymbolSeed | LocalSymbolSeed;
export type SymbolRetentionChain = readonly [SymbolSeedStep, ...(readonly SymbolReferenceStep[])];

type RetainedSymbol = {
    readonly decision: 'kept';
    readonly reason: 'dead-code-elimination-disabled' | 'reachable';
};

type RemovedSymbol = {
    readonly decision: 'removed';
    readonly reason: 'unreachable';
};

export type SymbolDecision = RemovedSymbol | RetainedSymbol;

export type InspectedSymbol = SymbolDecision & {
    readonly packagePath: string;
    readonly name: string;
    readonly line: number;
    readonly kind: string;
    readonly chain: SymbolRetentionChain | readonly [];
};

export type BundleSymbolInspection = {
    readonly bundle: AnalyzedBundle;
    readonly symbols: readonly InspectedSymbol[];
};

export type SymbolEliminationInspector = <TInput extends EliminationInput>(
    inputs: readonly TInput[]
) => Promise<readonly (BundleAnalysis<TInput> & BundleSymbolInspection)[]>;

export type SymbolGenerationInspector = <TInput extends EliminationInput>(
    generations: NonEmptyDependencyGenerations<TInput>
) => Promise<NonEmptyDependencyGenerations<BundleAnalysis<TInput> & BundleSymbolInspection>>;
