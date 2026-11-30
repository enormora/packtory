import type { LinkedBundle } from '../../linker/linked-bundle.ts';
import { indexLinkedArtifactReferences } from '../../dependency-scanner/artifact-module-reference.ts';
import type { DeadCodeEliminationTrace } from '../trace.ts';
import type { FileBindings } from '../reachability/binding-identifier.ts';
import { indexBundles } from './bundle-index.ts';
import { walkCrossBundleStatements } from './import-export-walker.ts';
import { createSeedStore, type SeedMap } from './seed-store.ts';

export type CrossBundleInput = {
    readonly bundle: LinkedBundle;
    readonly fileBindings: readonly FileBindings[];
    readonly localReachable: ReadonlySet<string>;
};

export function buildCrossBundleSeeds(inputs: readonly CrossBundleInput[], trace: DeadCodeEliminationTrace): SeedMap {
    const indexed = indexBundles(inputs);
    const seedStore = createSeedStore();
    for (const input of inputs) {
        for (const file of input.fileBindings) {
            const linkedReferences = indexLinkedArtifactReferences(file.moduleReferences);
            if (linkedReferences.size > 0) {
                walkCrossBundleStatements(file.sourceFile, {
                    indexed,
                    originalLineFor: file.originalLineFor,
                    registerSeed: seedStore.register,
                    sourceBundleName: input.bundle.name,
                    inputFilePath: file.inputFilePath,
                    sourceTargetFilePath: file.targetFilePath,
                    linkedReferences,
                    localReachable: input.localReachable,
                    trace
                });
            }
        }
    }
    return seedStore.seeds;
}
