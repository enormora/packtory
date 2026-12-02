import { map } from 'remeda';
import { Result } from 'true-myth';
import { all } from 'true-myth/result';
import type { NonEmptyTuple } from 'type-fest';
import type {
    PackageConfiguration,
    PackageWithPublishSettings,
    ParsedPacktoryConfiguration
} from './configuration.ts';

export function resolvePackagePublishSettings<TPackage extends Pick<PackageConfiguration, 'publishSettings'>>(
    packtoryConfiguration: Pick<ParsedPacktoryConfiguration, 'commonPackageSettings'> & {
        readonly packages: NonEmptyTuple<TPackage>;
    }
): Result<NonEmptyTuple<PackageWithPublishSettings<TPackage>>, string> {
    const commonPublishSettings = packtoryConfiguration.commonPackageSettings?.publishSettings;
    return all(map(packtoryConfiguration.packages, function (
        packageConfiguration
    ): Result<PackageWithPublishSettings<TPackage>, string> {
        const publishSettings = packageConfiguration.publishSettings ?? commonPublishSettings;
        if (publishSettings === undefined) {
            return Result.err('publishSettings must be set in commonPackageSettings or in every package');
        }
        return Result.ok({ ...packageConfiguration, publishSettings });
    }));
}

export function validateAllowScriptsConsistency(
    packtoryConfiguration: Readonly<ParsedPacktoryConfiguration>
): readonly string[] {
    const commonAttributes = packtoryConfiguration.commonPackageSettings?.additionalPackageManifestAttributes;
    const commonPublishSettings = packtoryConfiguration.commonPackageSettings?.publishSettings;

    return packtoryConfiguration.packages.flatMap(function (packageConfiguration) {
        const mergedAttributes = { ...commonAttributes, ...packageConfiguration.additionalPackageManifestAttributes };
        const resolvedPublishSettings = packageConfiguration.publishSettings ?? commonPublishSettings;

        if (!Object.hasOwn(mergedAttributes, 'scripts') || resolvedPublishSettings?.allowScripts === true) {
            return [];
        }
        const prefix = `Package "${packageConfiguration.name}": "scripts" in additionalPackageManifestAttributes`;
        return `${prefix} requires "publishSettings.allowScripts: true"`;
    });
}
