import type { WorkspaceInspector } from '../../report/inspectors/inspect-workspace.ts';
import { prepareEliminationInput } from '../../dead-code-eliminator/elimination-input.ts';
import type { EliminateBundle } from '../../dead-code-eliminator/analyzed-bundle.ts';
import type { BundleLinker } from '../../linker/linker.ts';
import type { ProgressBroadcastProvider } from '../../progress/progress-broadcaster.ts';
import type { ResourceResolver } from '../../resource-resolver/resource-resolver.ts';
import { reportResolvedBundle, reportLinkedBundle } from '../../report/resolution-reporting.ts';
import type { VersionManager } from '../../version-manager/manager.ts';
import type { BuildOptions, ResolveAndLinkOptions } from '../map-configuration.ts';

type LinkedBundle = Awaited<ReturnType<BundleLinker['linkBundle']>>;
type VersionedBundleWithManifest = Awaited<ReturnType<VersionManager['addVersion']>>;
type ResolvedBundle = Awaited<ReturnType<ResourceResolver['resolve']>>;
type DeclarationPromotions = Parameters<ResourceResolver['resolveWithPromotedDeclarationCompanions']>[1];
export type ResolveAndBuildDependencies = {
    readonly inspectWorkspace: WorkspaceInspector;
    readonly eliminateBundle: EliminateBundle;
    readonly linker: BundleLinker;
    readonly progressBroadcaster: ProgressBroadcastProvider;
    readonly resourceResolver: ResourceResolver;
    readonly versionManager: Pick<VersionManager, 'addVersion'>;
};

export type ResolveAndBuildOperations = {
    readonly build: (options: BuildOptions) => Promise<VersionedBundleWithManifest>;
    readonly resolveAndLink: (options: ResolveAndLinkOptions) => Promise<LinkedBundle>;
    readonly resolveAndLinkWithPromotedDeclarationCompanions: (
        options: ResolveAndLinkOptions,
        promotions: DeclarationPromotions
    ) => Promise<LinkedBundle>;
};

export function createResolveAndBuildOperations(dependencies: ResolveAndBuildDependencies): ResolveAndBuildOperations {
    async function linkResolvedBundle(
        options: ResolveAndLinkOptions,
        resolvedBundle: ResolvedBundle
    ): Promise<LinkedBundle> {
        reportResolvedBundle(
            dependencies.progressBroadcaster,
            resolvedBundle,
            options.mainPackageManifest,
            dependencies.inspectWorkspace
        );
        dependencies.progressBroadcaster.emit('linking', { packageName: options.name });
        const linkedBundle = await dependencies.linker.linkBundle({
            bundle: resolvedBundle,
            bundleDependencies: options.bundleDependencies,
            bundlePeerDependencies: options.bundlePeerDependencies
        });
        reportLinkedBundle(dependencies.progressBroadcaster, linkedBundle);
        return linkedBundle;
    }

    async function resolveAndLinkResolvedBundle(
        options: ResolveAndLinkOptions,
        resolveBundle: () => Promise<ResolvedBundle>
    ): Promise<LinkedBundle> {
        dependencies.progressBroadcaster.emit('resolving', { packageName: options.name });
        return await linkResolvedBundle(options, await resolveBundle());
    }

    async function resolveAndLinkWithPromotedDeclarations(
        options: ResolveAndLinkOptions,
        promotedDeclarationEntryFiles: readonly string[]
    ): Promise<LinkedBundle> {
        return await resolveAndLinkResolvedBundle(options, async function () {
            return await dependencies.resourceResolver.resolveWithPromotedDeclarations(
                options,
                promotedDeclarationEntryFiles
            );
        });
    }

    async function resolveAndLink(options: ResolveAndLinkOptions): Promise<LinkedBundle> {
        return await resolveAndLinkWithPromotedDeclarations(options, []);
    }

    async function resolveAndLinkWithPromotedDeclarationCompanions(
        options: ResolveAndLinkOptions,
        promotions: DeclarationPromotions
    ): Promise<LinkedBundle> {
        return await resolveAndLinkResolvedBundle(options, async function () {
            return await dependencies.resourceResolver.resolveWithPromotedDeclarationCompanions(
                options,
                promotions
            );
        });
    }

    async function build(options: BuildOptions): Promise<VersionedBundleWithManifest> {
        const {
            additionalFiles,
            bundleDependencies,
            bundlePeerDependencies,
            includeSourceMapFiles,
            name,
            sourcesFolder
        } = options;
        const linkedBundle = await resolveAndLink({
            name,
            sourcesFolder,
            roots: options.roots,
            surface: options.surface,
            includeSourceMapFiles,
            additionalFiles,
            mainPackageManifest: options.mainPackageManifest,
            additionalChangelogSourceFiles: { packageFiles: [], sharedFiles: [] },
            additionalPackageManifestAttributes: options.additionalPackageManifestAttributes,
            allowMutableSpecifiers: options.allowMutableSpecifiers,
            bundleDependencies,
            bundlePeerDependencies
        });

        const analyzedBundle = await dependencies.eliminateBundle(
            prepareEliminationInput(linkedBundle, new Set(), options.deadCodeElimination)
        );
        return dependencies.versionManager.addVersion({
            bundle: analyzedBundle,
            version: options.version,
            mainPackageManifest: options.mainPackageManifest,
            bundleDependencies: options.bundleDependencies,
            bundlePeerDependencies: options.bundlePeerDependencies,
            additionalPackageManifestAttributes: options.additionalPackageManifestAttributes,
            allowMutableSpecifiers: options.allowMutableSpecifiers
        });
    }

    return { build, resolveAndLink, resolveAndLinkWithPromotedDeclarationCompanions };
}
