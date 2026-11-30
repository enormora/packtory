import { contentDigest, valueFingerprint } from '../common/value-fingerprint.ts';
import { mapDependencyGenerations, type NonEmptyDependencyGenerations } from '../directed-graph/graph.ts';
import { packageRoots } from '../package-surface/manifest-surface.ts';
import type { EliminationInput } from './analyzed-bundle.ts';

function bundleInputIdentity(input: EliminationInput): string {
    const { bundle, entryPointFilePaths, deadCodeElimination } = input;
    const { rootLayout, ...bundleFields } = bundle;
    const { declaredSurface, roots } = packageRoots(rootLayout);
    return valueFingerprint({
        entryPointFilePaths,
        deadCodeElimination,
        bundle: {
            ...bundleFields,
            surface: declaredSurface,
            contents: bundle.contents.map(function (resource) {
                return valueFingerprint({
                    ...resource,
                    fileDescription: {
                        ...resource.fileDescription,
                        content: contentDigest(resource.fileDescription.content)
                    }
                });
            }),
            roots: Object.fromEntries(
                Object.entries(roots).map(function ([ name, root ]) {
                    return [ name, valueFingerprint(root) ];
                })
            ),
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
