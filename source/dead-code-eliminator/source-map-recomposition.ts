import { map } from 'remeda';
import { toSourceMapTransform, type SourceMapTransformSequence } from '../source-transformation/text-edits.ts';
import { recomposeSourceMap } from '../source-transformation/source-map.ts';
import { isNonEmpty } from '../common/non-empty.ts';
import type { AnalyzedBundleResource, AnalyzedResourceOutput } from './analyzed-bundle.ts';

export type ResourceTransforms = Pick<AnalyzedResourceOutput, 'transforms'> & {
    readonly resource: {
        readonly fileDescription: Pick<AnalyzedBundleResource['fileDescription'], 'targetFilePath'>;
    };
};

export function buildMapPathTransformIndex(
    outputs: readonly ResourceTransforms[],
    sourceMapTransformsByTargetPath: ReadonlyMap<string, SourceMapTransformSequence>
): ReadonlyMap<string, SourceMapTransformSequence> {
    const transformsByMapPath = new Map<string, SourceMapTransformSequence>();
    for (const [ targetPath, transforms ] of sourceMapTransformsByTargetPath) {
        transformsByMapPath.set(`${targetPath}.map`, transforms);
    }

    outputs.forEach(function ({ resource, transforms }) {
        if (!isNonEmpty(transforms)) {
            return;
        }
        const mapPath = `${resource.fileDescription.targetFilePath}.map`;
        const mapped = map(transforms, toSourceMapTransform);
        const existing = transformsByMapPath.get(mapPath);
        transformsByMapPath.set(mapPath, existing === undefined ? mapped : [ ...existing, ...mapped ]);
    });

    return transformsByMapPath;
}

export function recomposePairedSourceMaps(
    contents: readonly AnalyzedBundleResource[],
    transformsByMapPath: ReadonlyMap<string, SourceMapTransformSequence>
): readonly AnalyzedBundleResource[] {
    return contents.map(function (resource) {
        const sourceMapTransforms = transformsByMapPath.get(resource.fileDescription.targetFilePath);
        if (sourceMapTransforms === undefined) {
            return resource;
        }
        const recomposed = recomposeSourceMap(resource.fileDescription.content, sourceMapTransforms);
        return {
            ...resource,
            fileDescription: { ...resource.fileDescription, content: recomposed }
        };
    });
}
