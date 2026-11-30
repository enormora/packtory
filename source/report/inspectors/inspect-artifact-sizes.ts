import { isPackageManifestPath } from '../../common/package-layout.ts';
import type { FileDescription } from '../../file-manager/file-description.ts';
import type { ArtifactEntry } from '../../progress/progress-broadcaster.ts';

function inferArtifactKind(filePath: string): ArtifactEntry['kind'] {
    if (isPackageManifestPath(filePath)) {
        return 'manifest';
    }
    if (filePath.endsWith('.sbom.json') || filePath.endsWith('.cyclonedx.json')) {
        return 'software-bill-of-materials';
    }
    if (/\.(?:cjs|d\.[cm]ts|jsx?|map|mjs|tsx?)$/u.test(filePath)) {
        return 'source';
    }
    return 'additional';
}

type GeneratedArtifactDescriptor = {
    readonly inputFilePath?: never;
    readonly isSubstituted?: never;
};

type SourcedArtifactDescriptor = {
    readonly inputFilePath: string;
    readonly isSubstituted: boolean;
};

export type ArtifactDescriptor = FileDescription & (GeneratedArtifactDescriptor | SourcedArtifactDescriptor);

export function inspectArtifactSizes(contents: readonly ArtifactDescriptor[]): readonly ArtifactEntry[] {
    return contents.map(function (entry): ArtifactEntry {
        const details = {
            path: entry.filePath,
            sizeBytes: Buffer.byteLength(entry.content),
            kind: inferArtifactKind(entry.filePath)
        };
        if (entry.inputFilePath === undefined) {
            return { ...details, status: 'generated', badges: [] };
        }
        return {
            ...details,
            sourcePath: entry.inputFilePath,
            status: entry.isSubstituted ? 'changed' : 'unchanged',
            badges: entry.isSubstituted ? [ 'import-path-rewrite' ] : []
        };
    });
}
