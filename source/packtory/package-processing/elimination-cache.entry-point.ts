import { randomUUID as createUniqueIdentifier } from 'node:crypto';
import fileSystem from 'node:fs/promises';
import {
    createEliminationCache,
    type CachedEliminationRequest,
    type EliminationCache,
    type ObservedElimination
} from '../../dead-code-eliminator/elimination-cache.ts';
import {
    attachEliminationOutputs,
    collectEliminationOutputs
} from '../../dead-code-eliminator/elimination-outputs.ts';
import {
    createEliminationStorage,
    type EliminationStorage
} from '../../dead-code-eliminator/elimination-storage.ts';
import { createAtomicFileWriter } from '../../file-manager/atomic-file-writer.ts';
import type { FileManager } from '../../file-manager/file-manager.ts';
import { createEliminationToolIdentity } from './elimination-tool-identity.entry-point.ts';
import type { DecorateElimination } from './package-processing.entry-point.ts';

type EliminationOutputs = Awaited<ReturnType<EliminationCache>>;
type EliminationOperations = Parameters<DecorateElimination>[0];
type EliminationGenerations = CachedEliminationRequest['generations'];

async function cacheIdentity(
    resolveToolIdentity: () => Promise<string>,
    inputIdentity: string | null
): Promise<string | null> {
    if (inputIdentity === null) {
        return null;
    }
    try {
        return JSON.stringify([ await resolveToolIdentity(), inputIdentity ]);
    } catch {
        return null;
    }
}

async function observeElimination(
    analysis: EliminationOperations,
    generations: EliminationGenerations
): Promise<ObservedElimination> {
    return analysis.observe(async function (eliminate) {
        return collectEliminationOutputs(await eliminate(generations));
    });
}

function reportFrom(analysis: EliminationOperations, generations: EliminationGenerations) {
    return function (outputs: EliminationOutputs): void {
        const pairs = attachEliminationOutputs(generations, outputs).flat().map(function (entry) {
            return [ entry.input.bundle, entry.bundle ] as const;
        });
        analysis.report(pairs);
    };
}

function cacheElimination(
    analysis: EliminationOperations,
    storage: EliminationStorage
): ReturnType<DecorateElimination> {
    const cache = createEliminationCache({ storage, validate: analysis.validate });
    const resolveToolIdentity = createEliminationToolIdentity(analysis.resolveVersions);
    const memory = new Map<string, EliminationOutputs>();
    async function readOutputs(identity: string, generations: EliminationGenerations): Promise<EliminationOutputs> {
        const report = reportFrom(analysis, generations);
        const inMemory = memory.get(identity);
        if (inMemory !== undefined) {
            report(inMemory);
            return inMemory;
        }
        const outputs = await cache({
            identity,
            generations,
            async observe() {
                return observeElimination(analysis, generations);
            },
            report
        });
        memory.clear();
        memory.set(identity, outputs);
        return outputs;
    }
    return async function (generations) {
        const identity = await cacheIdentity(resolveToolIdentity, analysis.fingerprint(generations));
        if (identity === null) {
            memory.clear();
            return analysis.eliminate(generations);
        }
        return attachEliminationOutputs(generations, await readOutputs(identity, generations));
    };
}

export function createDiskEliminationDecorator(fileManager: FileManager, folder: string): DecorateElimination {
    const writeFile = createAtomicFileWriter({
        writeFile: fileManager.writeFile,
        removeFile: fileManager.removeFile,
        replaceFile: fileSystem.rename,
        temporaryPathFor(destination) {
            return `${destination}.${createUniqueIdentifier()}.tmp`;
        }
    });
    const storage = createEliminationStorage(folder, { readFile: fileManager.readFile, writeFile });
    return function (analysis) {
        return cacheElimination(analysis, storage);
    };
}
