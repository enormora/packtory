import type { AnalyzedBundle } from '../../dead-code-eliminator/analyzed-bundle.ts';
import {
    attributeChangelogSourceFiles,
    collectManifestChangelogSourceFiles,
    type ChangelogSourceAttributionDependencies
} from '../changelog-source-attribution.ts';
import type { BuildAndPublishOptions } from '../map-configuration.ts';
import type { VersionProviderContext } from './version-trigger.ts';

type AttributionKey = 'additionalChangelogSourceFiles' | 'additionalPackageManifestAttributes' | 'mainPackageManifest';
type VersionProviderOptionKey = AttributionKey | 'ignoredAttributionPaths' | 'registrySettings' | 'versioning';

export type VersionProviderOptions = Pick<BuildAndPublishOptions, VersionProviderOptionKey>;

function allConfiguredChangelogSourceFiles(options: VersionProviderOptions): readonly string[] {
    return [
        ...options.additionalChangelogSourceFiles.sharedFiles,
        ...options.additionalChangelogSourceFiles.packageFiles
    ];
}

export async function createVersionProviderContext(
    dependencies: ChangelogSourceAttributionDependencies,
    analyzedBundle: AnalyzedBundle,
    options: VersionProviderOptions,
    release: Pick<VersionProviderContext, 'changedManifestFields' | 'stage'>
): Promise<VersionProviderContext> {
    let targetSourceFiles: readonly string[] = [];
    if (options.versioning.provideVersion !== undefined) {
        const manifestChangelogSourceFiles = collectManifestChangelogSourceFiles(
            {
                ...options.mainPackageManifest,
                additionalPackageManifestAttributes: options.additionalPackageManifestAttributes
            },
            allConfiguredChangelogSourceFiles(options)
        );
        targetSourceFiles = await attributeChangelogSourceFiles(
            dependencies,
            analyzedBundle,
            manifestChangelogSourceFiles
        );
    }

    return {
        ignoredAttributionPaths: options.ignoredAttributionPaths,
        registrySettings: options.registrySettings,
        targetSourceFiles,
        ...release
    };
}
