import { Node as TypeScriptMorphNode, type Statement } from 'ts-morph';
import type { ExportGraph } from '../exports/module-export-model.ts';
import { emitRetentionSeed, type DeadCodeEliminationTrace, type LocalSeedReason } from '../trace.ts';
import {
    bindingIdentifier,
    type ClassifiedFileBindings,
    type DeclarationNodeIndex
} from './binding-identifier.ts';
import { collectIdentifierTargets } from './identifier-target-collector.ts';
import { collectImpureStatements } from './impure-statements.ts';

type LocalSeed = {
    readonly bindingIdentifier: string;
    readonly statement: Statement;
    readonly reason: LocalSeedReason;
};

export type SeedCollectionContext = {
    readonly exportGraph: ExportGraph;
    readonly declarationIndex: DeclarationNodeIndex;
};

export type LocalSeedGatheringInput = {
    readonly files: readonly ClassifiedFileBindings[];
    readonly entryPointFilePaths: ReadonlySet<string>;
    readonly declarationIndex: DeclarationNodeIndex;
    readonly bundleName: string;
    readonly trace: DeadCodeEliminationTrace;
};

function statementSeeds(
    statements: readonly Statement[],
    context: SeedCollectionContext,
    reason: LocalSeedReason
): readonly LocalSeed[] {
    return statements.flatMap(function (statement) {
        const targets = collectIdentifierTargets(statement, context.declarationIndex, context.exportGraph);
        const seeds = new Set(
            Array.from(targets).flatMap(function (target) {
                return [ target, ...context.exportGraph.bindingDependencies(target) ];
            })
        );
        return Array.from(
            seeds,
            function (seed) {
                return {
                    bindingIdentifier: seed,
                    statement,
                    reason
                };
            }
        );
    });
}

function entryPointExportDeclarationSeeds(
    file: ClassifiedFileBindings,
    context: SeedCollectionContext
): readonly LocalSeed[] {
    return file.sourceFile.getStatements().flatMap(function (statement) {
        return TypeScriptMorphNode.isExportDeclaration(statement)
            ? statementSeeds([ statement ], context, 'entry-export-declaration')
            : [];
    });
}

function exportedBindingSeeds(file: ClassifiedFileBindings): readonly LocalSeed[] {
    return file.bindings.flatMap<LocalSeed>(function (binding) {
        return binding.isExported
            ? {
                bindingIdentifier: bindingIdentifier(file.targetFilePath, binding.name),
                statement: binding.statement,
                reason: 'entry-export'
            }
            : [];
    });
}

function seedsForFile(
    file: ClassifiedFileBindings,
    isEntry: boolean,
    context: SeedCollectionContext
): readonly LocalSeed[] {
    const impureStatements = collectImpureStatements(file.effectStatements);
    return [
        ...isEntry ? [ ...exportedBindingSeeds(file), ...entryPointExportDeclarationSeeds(file, context) ] : [],
        ...statementSeeds(impureStatements, context, 'impure-statement')
    ];
}

type SeedRecording = {
    readonly bundleName: string;
    readonly trace: DeadCodeEliminationTrace;
    readonly exportGraph: ExportGraph;
};

type LocatedSeed = { readonly file: ClassifiedFileBindings; readonly seed: LocalSeed; };
type SeedRegistration = Readonly<Pick<Map<string, LocatedSeed>, 'get' | 'set'>>;

function addSeed(seeds: SeedRegistration, file: ClassifiedFileBindings, seed: LocalSeed): void {
    const located = seeds.get(seed.bindingIdentifier) ?? { file, seed };
    seeds.set(seed.bindingIdentifier, located);
}

function recordSeeds(seeds: ReadonlyMap<string, LocatedSeed>, recording: SeedRecording): void {
    const { bundleName, exportGraph, trace } = recording;
    if (trace === undefined) {
        return;
    }
    for (const { file, seed } of seeds.values()) {
        if (!exportGraph.nodes.has(seed.bindingIdentifier)) {
            emitRetentionSeed(trace, {
                type: 'local-seed-added',
                bundleName,
                bindingIdentifier: seed.bindingIdentifier,
                inputFilePath: file.inputFilePath,
                line: file.originalLineFor(seed.statement),
                reason: seed.reason
            });
        }
    }
}

function moduleEvaluationSeeds(
    file: ClassifiedFileBindings,
    evaluationBindings: ReadonlySet<string>
): readonly LocalSeed[] {
    return file.bindings.flatMap<LocalSeed>(function (binding) {
        const identifier = bindingIdentifier(file.targetFilePath, binding.name);
        return evaluationBindings.has(identifier)
            ? { bindingIdentifier: identifier, statement: binding.statement, reason: 'module-evaluation' }
            : [];
    });
}

export function gatherLocalSeeds(
    input: LocalSeedGatheringInput,
    exportGraph: ExportGraph
): Set<string> {
    const seeds = new Map<string, LocatedSeed>();
    const context = { exportGraph, declarationIndex: input.declarationIndex };
    for (const file of input.files) {
        const isEntry = input.entryPointFilePaths.has(file.targetFilePath);
        seedsForFile(file, isEntry, context).forEach(function (seed) {
            addSeed(seeds, file, seed);
        });
    }
    const evaluationBindings = new Set(exportGraph.roots().flatMap(exportGraph.bindingDependencies));
    for (const file of input.files) {
        moduleEvaluationSeeds(file, evaluationBindings).forEach(function (seed) {
            addSeed(seeds, file, seed);
        });
    }
    recordSeeds(seeds, { bundleName: input.bundleName, trace: input.trace, exportGraph });
    return new Set(seeds.keys());
}
