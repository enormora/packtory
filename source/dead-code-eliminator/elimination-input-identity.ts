import { mapValues } from 'remeda';
import { contentDigest, valueFingerprint } from '../common/value-fingerprint.ts';
import { mapDependencyGenerations, type NonEmptyDependencyGenerations } from '../directed-graph/graph.ts';
import type { LinkedBundleResource } from '../linker/linked-bundle.ts';
import type { EliminationInput } from './analyzed-bundle.ts';

function bundleInputIdentity(input: EliminationInput): string {
    const { bundle, entryPointFilePaths, deadCodeElimination } = input;
    const { rootLayout, ...bundleFields } = bundle;
    const { declaredSurface, roots } = rootLayout;
    return valueFingerprint({
        entryPointFilePaths,
        deadCodeElimination,
        bundle: {
            ...bundleFields,
            surface: declaredSurface,
            contents: bundle.contents.map(function (resource): string {
                const fingerprintResource: LinkedBundleResource = {
                    ...resource,
                    fileDescription: {
                        ...resource.fileDescription,
                        content: contentDigest(resource.fileDescription.content)
                    }
                };
                return valueFingerprint(fingerprintResource);
            }),
            roots: mapValues(roots, valueFingerprint),
            sourceMapTransformsByTargetPath: new Map(Array.from(
                bundle.sourceMapTransformsByTargetPath,
                function ([ target, transforms ]) {
                    return [ target, transforms.map(valueFingerprint) ];
                }
            ))
        }
    });
}

export function eliminationInputIdentity(generations: NonEmptyDependencyGenerations<EliminationInput>): string | null {
    try {
        return valueFingerprint(mapDependencyGenerations(generations, bundleInputIdentity));
    } catch {
        return null;
    }
}
