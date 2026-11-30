import { packageManifestFilePath } from '../../common/package-layout.ts';
import type { PublicBuildAndPublishResult } from '../../packtory/package-publication.ts';

type FinalArtifactContent = {
    readonly content: string;
    readonly sourcePath?: string | undefined;
};

export type BundleArtifactIndex = ReadonlyMap<string, ReadonlyMap<string, FinalArtifactContent>>;

type BuiltBundle = PublicBuildAndPublishResult['bundle'];
type ArtifactPath = Pick<
    BuiltBundle['contents'][number]['fileDescription'],
    'content' | 'inputFilePath' | 'targetFilePath'
>;
type BundleArtifacts = {
    readonly bundle: Pick<BuiltBundle, 'name'> & {
        readonly contents: readonly { readonly fileDescription: ArtifactPath; }[];
        readonly manifestFile: Pick<BuiltBundle['manifestFile'], 'content'>;
    };
};

export function buildBundleArtifactIndex(results: readonly BundleArtifacts[]): BundleArtifactIndex {
    return new Map(
        results.map(function (result) {
            const entries = new Map<string, FinalArtifactContent>([
                [ packageManifestFilePath, { content: result.bundle.manifestFile.content } ]
            ]);
            for (const entry of result.bundle.contents) {
                entries.set(entry.fileDescription.targetFilePath, {
                    content: entry.fileDescription.content,
                    sourcePath: entry.fileDescription.inputFilePath
                });
            }
            return [ result.bundle.name, entries ] as const;
        })
    );
}
