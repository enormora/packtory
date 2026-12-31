import assert from 'node:assert';
import type { DirectoryEntry } from '../file-manager/file-manager.ts';
import {
    createVendorMaterializer,
    type MaterializedExternals,
    type VendorMaterializer,
    type ExternalDependencySource
} from '../vendor-materializer/vendor-materializer.ts';
import type { VendorMaterializerFailure } from '../vendor-materializer/vendor-materializer-failure.ts';
import { createFakeFileManager, type FakeFileManager } from './fake-file-manager.ts';

type ReadabilityResponse = { readonly value: { readonly isReadable: boolean; }; };
export type StringResponse = { readonly error: Error; } | { readonly value: string; };

type DirectoryEntriesResponse = {
    readonly value: readonly DirectoryEntry[];
};

export type FakeSetup = {
    readonly readabilities: readonly ReadabilityResponse[];
    readonly realPaths: readonly StringResponse[];
    readonly listings: readonly DirectoryEntriesResponse[];
    readonly fileReads: readonly StringResponse[];
    readonly executableStatuses?: readonly boolean[];
};

export function setupFileManager(setup: FakeSetup): FakeFileManager {
    const fileManager = createFakeFileManager({
        simulatedCheckReadabilityResponses: setup.readabilities,
        simulatedRealPathResponses: setup.realPaths,
        simulatedListDirectoryResponses: setup.listings,
        simulatedReadFileResponses: setup.fileReads
    });
    let index = 0;
    return {
        ...fileManager,
        async isExecutable() {
            const executable = setup.executableStatuses?.[index] ?? false;
            index += 1;
            return executable;
        }
    };
}

export function expectOk(
    result: Awaited<ReturnType<VendorMaterializer['materializeExternals']>>
): MaterializedExternals {
    if (result.isErr) {
        assert.fail(`expected materializeExternals to succeed but it returned ${JSON.stringify(result.error)}`);
    }
    return result.value;
}

export function expectError(
    result: Awaited<ReturnType<VendorMaterializer['materializeExternals']>>
): VendorMaterializerFailure {
    if (result.isOk) {
        assert.fail('expected materializeExternals to fail but it returned Ok');
    }
    return result.error;
}

export async function runWith(setup: FakeSetup, source: ExternalDependencySource): Promise<MaterializedExternals> {
    const fileManager = setupFileManager(setup);
    const materializer = createVendorMaterializer({ fileManager });
    return expectOk(await materializer.materializeExternals({ dependencySources: [ source ] }));
}

export async function runExpectingFailure(
    setup: FakeSetup,
    source: ExternalDependencySource
): Promise<VendorMaterializerFailure> {
    const fileManager = setupFileManager(setup);
    const materializer = createVendorMaterializer({ fileManager });
    return expectError(await materializer.materializeExternals({ dependencySources: [ source ] }));
}

export function targetRelativePaths(result: MaterializedExternals): readonly string[] {
    return result.entries.map(function (entry) {
        return entry.targetRelativePath;
    });
}
