import { packageRoots } from '../package-surface/manifest-surface.ts';
import { rootFiles } from '../common/package-root.ts';
import type { ResolvedBundle, RootFileDescription } from '../resource-resolver/resolved-bundle.ts';
import { declarationCompanionCandidates } from '../common/declaration-companion-paths.ts';
import { substituteDependencies } from './substitute-bundles.ts';
import type { BundleSubstitutionSource, LinkedBundle } from './linked-bundle.ts';
import { createGraphFromResolvedBundle } from './resource-graph.ts';

type LinkBundleOptions = {
    readonly bundle: ResolvedBundle;
    readonly bundleDependencies: readonly BundleSubstitutionSource[];
    readonly bundlePeerDependencies: readonly BundleSubstitutionSource[];
};

export type BundleLinker = {
    linkBundle: (options: LinkBundleOptions) => Promise<LinkedBundle>;
};

function flattenRoots(roots: Readonly<Record<string, RootFileDescription>>): string[] {
    return Object.values(roots).flatMap(function (root) {
        return rootFiles(root).map(function (file) {
            return file.inputFilePath;
        });
    });
}

function declarationCompanionRoots(
    contents: ResolvedBundle['contents'],
    retainedInputFilePaths: ReadonlySet<string>,
    substitutedInputFilePaths: ReadonlySet<string>
): readonly string[] {
    const inputFilePaths = new Set(contents.map(function (content) {
        return content.fileDescription.inputFilePath;
    }));
    return contents.flatMap(function (content) {
        if (!retainedInputFilePaths.has(content.fileDescription.inputFilePath)) {
            return [];
        }
        return declarationCompanionCandidates(content.fileDescription.inputFilePath).filter(function (candidate) {
            return inputFilePaths.has(candidate) && !substitutedInputFilePaths.has(candidate);
        });
    });
}

export function createBundleLinker(): BundleLinker {
    return {
        async linkBundle(options) {
            const { bundle, bundleDependencies, bundlePeerDependencies } = options;
            const resourceGraph = createGraphFromResolvedBundle(bundle);
            const substitutedGraph = substituteDependencies(resourceGraph, bundleDependencies, bundlePeerDependencies);

            const rootFilePaths = flattenRoots(packageRoots(bundle.rootLayout).roots);
            const linked = substitutedGraph.flatten(rootFilePaths, function (retained) {
                const substitutedInputFilePaths = new Set(
                    retained.substitutedInputFilePathsByPackageName.values().flatMap(function (inputFilePaths) {
                        return inputFilePaths;
                    })
                );
                return declarationCompanionRoots(bundle.contents, retained.inputFilePaths, substitutedInputFilePaths);
            });
            return {
                ...linked,
                name: bundle.name,
                exportPackageManifest: bundle.exportPackageManifest,
                rootLayout: bundle.rootLayout
            };
        }
    };
}
