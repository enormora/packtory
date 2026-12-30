import type { Maybe } from 'true-myth';
import type { BuildAndPublishOptions } from '../map-configuration.ts';
import type { VersionTrigger } from '../../progress/progress-broadcaster.ts';
import { validateManualVersion, type VersionProviderInput } from '../../configuration/manual-versioning-settings.ts';

export type VersionProviderContext = Pick<
    VersionProviderInput,
    'changedManifestFields' | 'ignoredAttributionPaths' | 'registrySettings' | 'stage' | 'targetSourceFiles'
>;

export type VersionSelection = Pick<BuildAndPublishOptions, 'name' | 'versioning'>;
type Versioning = Pick<BuildAndPublishOptions, 'versioning'>;

export async function determineBuildVersion(
    currentVersion: Maybe<string>,
    options: VersionSelection,
    context: VersionProviderContext
): Promise<string> {
    if (options.versioning.provideVersion !== undefined) {
        return validateManualVersion(
            await options.versioning.provideVersion({
                ...context,
                packageName: options.name,
                currentVersion: currentVersion.isJust ? currentVersion.value : undefined
            })
        );
    }
    if (currentVersion.isJust) {
        return currentVersion.value;
    }
    if (!options.versioning.automatic) {
        return options.versioning.version;
    }
    return options.versioning.minimumVersion ?? '0.0.0';
}

export function shouldIncreaseVersion(currentVersion: Maybe<string>, options: Versioning): boolean {
    if (!options.versioning.automatic) {
        return false;
    }
    return currentVersion.isJust || options.versioning.minimumVersion === undefined;
}

export function inferVersionTriggerWithoutBump(
    currentVersion: Maybe<string>,
    options: Versioning
): VersionTrigger {
    if (!options.versioning.automatic) {
        return 'pinned';
    }
    if (currentVersion.isJust) {
        return 'auto-patch-bump';
    }
    if (options.versioning.minimumVersion !== undefined) {
        return 'minimum';
    }
    return 'initial';
}
