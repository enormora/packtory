import { Maybe } from 'true-myth';
import { noPublication } from '../bundle-emitter/publication-outcome.ts';
import type { ValidConfigurationResult } from '../configuration/validation.ts';
import type { PreparedBuildResult, PublishableBuildResult } from '../packtory/package-publication.ts';
import type { PreparedReleasePackage, PublishStageResult } from '../packtory/stages/publish-stage.ts';
import { analyzedBundle, versionedBundleWithManifest } from './bundle-fixtures.ts';
import {
    packageConfigurationFixture,
    publicPublishSettings,
    validConfigurationFixture
} from './configuration-fixtures.ts';
import { createResolveOptions } from './package-processor-test-support.ts';
import { resolvedPackageScheduleFixture } from './resolved-package-schedule-fixtures.ts';

type ResolvedPackageForBuild = PreparedReleasePackage['resolvedPackage'];
type BuildAndPublishResult = Extract<PublishStageResult, { readonly isOk: true; }>['value'][number];

export function publishableConfigurationFixture(name: string): ValidConfigurationResult {
    return validConfigurationFixture({
        packages: [ packageConfigurationFixture({ name, publishSettings: publicPublishSettings }) ]
    });
}

export function configurationWithPackageChangelog(): ValidConfigurationResult {
    const validated = publishableConfigurationFixture('package-a');
    return {
        ...validated,
        packtoryConfiguration: {
            ...validated.packtoryConfiguration,
            changelog: { outputs: [ { kind: 'package-file', path: 'CHANGELOG.md' } ] }
        }
    };
}

export function publishableConfigurationFixtures(
    packageNames: readonly [string, ...(readonly string[])]
): ValidConfigurationResult {
    return validConfigurationFixture({
        packages: packageNames.map(function (name) {
            return packageConfigurationFixture({ name, publishSettings: publicPublishSettings });
        })
    });
}

export async function resolvedPublishScheduleFixture(
    configuration: ValidConfigurationResult
): ReturnType<typeof resolvedPackageScheduleFixture> {
    return resolvedPackageScheduleFixture(configuration, function (name) {
        return analyzedBundle({ name });
    });
}

export function resolvedPublishPackageFixture(name: string): ResolvedPackageForBuild {
    const configuration = publishableConfigurationFixture(name);
    const [ generation ] = configuration.dependencyTopology.generations;
    return {
        analyzedBundle: analyzedBundle({ name }),
        resolveOptions: { ...createResolveOptions(), name },
        packagePlan: generation[0].packagePlan
    };
}

export function prepareReleasePackageFixture(result: PreparedBuildResult): PreparedReleasePackage {
    return { result, resolvedPackage: resolvedPublishPackageFixture(result.bundle.name) };
}

export function versionedPublishBundleFixture(name: string, version: string): BuildAndPublishResult['bundle'] {
    return {
        ...versionedBundleWithManifest({ name, version }),
        packageManifest: { name, version }
    };
}

export function buildAndPublishResultFixture(bundle: BuildAndPublishResult['bundle']): PublishableBuildResult {
    return {
        bundle,
        status: 'new-version',
        publication: noPublication,
        extraFiles: [],
        previousReleaseArtifacts: Maybe.nothing()
    };
}
