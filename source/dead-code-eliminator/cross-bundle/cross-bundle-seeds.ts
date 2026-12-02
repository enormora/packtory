import type { LinkedBundle } from '../../linker/linked-bundle.ts';
import {
    indexArtifactReferences,
    type LinkedCodeArtifactModuleReference
} from '../../dependency-scanner/artifact-module-reference.ts';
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

type LinkedFileReference = {
    readonly file: FileBindings;
    readonly reference: LinkedCodeArtifactModuleReference;
};

function linkedFileReferences(files: readonly FileBindings[]): Iterable<LinkedFileReference> {
    return files.values().flatMap(function (file) {
        return file.moduleReferences
            .values()
            .filter(function (reference) {
                return reference.type === 'linked-code';
            })
            .map(function (reference) {
                return { file, reference };
            });
    });
}

export function buildCrossBundleSeeds(inputs: readonly CrossBundleInput[], trace: DeadCodeEliminationTrace): SeedMap {
    const indexed = indexBundles(inputs);
    const seedStore = createSeedStore();
    for (const input of inputs) {
        const files = Map.groupBy(linkedFileReferences(input.fileBindings), function ({ file }) {
            return file;
        });
        for (const [ file, references ] of files) {
            const linkedReferences = indexArtifactReferences(references.map(function ({ reference }) {
                return reference;
            }));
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
    return seedStore.seeds;
}
