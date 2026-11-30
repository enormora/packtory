import type { ArchiveFileDescription, FileDescription } from '../file-manager/file-description.ts';
import type { FileManager } from '../file-manager/file-manager.ts';
import type { ArtifactEntry, ProgressBroadcastProvider } from '../progress/progress-broadcaster.ts';
import type { ArtifactSourcePackage } from '../published-package/published-package.ts';
import { inspectArtifactSizes } from '../report/inspectors/inspect-artifact-sizes.ts';
import type { TarballBuilder } from '../tar/tarball-builder.ts';
import { validateVendorEntrySource, type VendorEntry } from '../vendor-materializer/vendor-entry.ts';
import type { ZipBuilder } from '../zip/zip-builder.ts';
import { collectArtifactContents, describeArtifactsForReport } from './content-collection.ts';
import { writeArtifactsToFolder } from './folder-writer.ts';

export type ArtifactsBuilderDependencies = {
    readonly fileManager: FileManager;
    readonly tarballBuilder: TarballBuilder;
    readonly zipBuilder: ZipBuilder;
    readonly progressBroadcaster: ProgressBroadcastProvider;
};

type TarballArtifact = {
    readonly tarData: Buffer;
};

type ZipArtifact = {
    readonly zipData: Buffer;
};

export type ArtifactsBuilder = {
    collectContents: (
        bundle: ArtifactSourcePackage,
        prefix?: string,
        extraFiles?: readonly FileDescription[]
    ) => readonly FileDescription[];
    buildTarball: (
        bundle: ArtifactSourcePackage,
        extraFiles?: readonly FileDescription[],
        vendorEntries?: readonly VendorEntry[]
    ) => Promise<TarballArtifact>;
    buildZip: (
        bundle: ArtifactSourcePackage,
        extraFiles?: readonly FileDescription[],
        vendorEntries?: readonly VendorEntry[]
    ) => Promise<ZipArtifact>;
    buildFolder: (
        bundle: ArtifactSourcePackage,
        targetFolder: string,
        extraFiles?: readonly FileDescription[],
        vendorEntries?: readonly VendorEntry[]
    ) => Promise<void>;
};

export function describeArtifactEntries(
    bundle: ArtifactSourcePackage,
    prefix: string | undefined,
    extraFiles: readonly FileDescription[]
): readonly ArtifactEntry[] {
    return inspectArtifactSizes(describeArtifactsForReport(bundle, prefix, extraFiles));
}

export function createArtifactsBuilder(dependencies: ArtifactsBuilderDependencies): ArtifactsBuilder {
    const { fileManager, tarballBuilder, zipBuilder, progressBroadcaster } = dependencies;

    function collectContents(
        bundle: ArtifactSourcePackage,
        prefix?: string,
        extraFiles: readonly FileDescription[] = []
    ): readonly FileDescription[] {
        const artifactContents = collectArtifactContents(bundle, prefix, extraFiles);

        if (progressBroadcaster.hasSubscribers('artifactsCollected')) {
            progressBroadcaster.emit('artifactsCollected', {
                packageName: bundle.name,
                entries: describeArtifactEntries(bundle, prefix, extraFiles)
            });
        }

        return artifactContents;
    }

    async function collectArchiveContents(
        bundle: ArtifactSourcePackage,
        prefix: string | undefined,
        extraFiles: readonly FileDescription[] | undefined,
        vendorEntries: readonly VendorEntry[]
    ): Promise<readonly ArchiveFileDescription[]> {
        const contents: ArchiveFileDescription[] = Array.from(collectContents(bundle, prefix, extraFiles));
        for (const entry of vendorEntries) {
            await validateVendorEntrySource(fileManager, entry);
            contents.push({
                filePath: prefix === undefined ? entry.targetRelativePath : `${prefix}/${entry.targetRelativePath}`,
                content: await fileManager.readFileBytes(entry.sourceAbsolutePath),
                isExecutable: entry.isExecutable
            });
        }
        return contents;
    }

    return {
        collectContents,

        async buildTarball(bundle, extraFiles, vendorEntries = []) {
            const contents = await collectArchiveContents(bundle, 'package', extraFiles, vendorEntries);
            const tarData = await tarballBuilder.build(contents);
            return { tarData };
        },

        async buildZip(bundle, extraFiles, vendorEntries = []) {
            const contents = await collectArchiveContents(bundle, undefined, extraFiles, vendorEntries);
            const zipData = await zipBuilder.build(contents);
            return { zipData };
        },

        async buildFolder(bundle, targetFolder, extraFiles, vendorEntries = []) {
            const contents = collectContents(bundle, undefined, extraFiles);
            await writeArtifactsToFolder(fileManager, targetFolder, contents, vendorEntries);
        }
    };
}
