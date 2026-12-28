import { describe, expect, test } from 'tstyche';
import type { ValidConfigurationWithoutRegistryResult } from '../configuration/validation.ts';
import type { PublishSettings } from '../configuration/publish-settings.ts';
import type { PackageReleaseDiff } from '../report/release-diff/file-set-diff.ts';
import type { PackageProcessor } from './package-processing/package-processor.ts';
import type {
    BuildOptions,
    configurationToResolveAndLinkOptions,
    BuildOptionsForPackage,
    ResolveAndLinkOptions
} from './map-configuration.ts';
import type { PublicResolvedPackage, ResolvedPackage } from './resolved-package.ts';
import type { LinkedPackage } from './stages/package-resolution-stage.ts';
import type { prepareReleasePackages } from './stages/publish-stage.ts';

describe('publish invariants', function () {
    test('a built manifest always uses package.json and is never executable', function () {
        type ManifestFile = Awaited<ReturnType<PackageProcessor['build']>>['manifestFile'];

        expect<ManifestFile['filePath']>().type.toBe<'package.json'>();
        expect<ManifestFile['isExecutable']>().type.toBe<false>();
    });

    test('preparation yields an outcome without attaching a publication action', function () {
        type Preparation = Awaited<ReturnType<typeof prepareReleasePackages>>;
        type Ready = Extract<Preparation, { readonly isOk: true; }>;
        type Package = Ready['value'][number][number];

        expect<Ready['value']>().type.not.toBeAssignableFrom<readonly []>();
        expect<keyof Preparation>().type.not.toBeAssignableFrom<'publish'>();
        expect<keyof Package>().type.not.toBeAssignableFrom<'name'>();
        expect<Package['processorOptions']['buildOptions']['name']>().type.toBe<string>();
        expect<Package['result']['publication']['type']>().type.toBe<'none'>();
    });

    test('linked package identity comes from its resolution options', function () {
        expect<keyof LinkedPackage>().type.not.toBeAssignableFrom<'name'>();
        expect<LinkedPackage['resolveOptions']['name']>().type.toBe<string>();
    });

    test('resolved package identity is projected only for public results', function () {
        expect<keyof ResolvedPackage>().type.not.toBeAssignableFrom<'name'>();
        expect<ResolvedPackage['resolveOptions']['name']>().type.toBe<string>();
        expect<PublicResolvedPackage['name']>().type.toBe<string>();
    });

    test('build and resolve options carry a surface that has been selected during configuration', function () {
        type ConfiguredSurface =
            ValidConfigurationWithoutRegistryResult['packageGenerations'][number][number]['surface'];
        expect<BuildOptions['surface']>().type.toBe<ConfiguredSurface>();
        expect<ResolveAndLinkOptions['surface']>().type.toBe<ConfiguredSurface>();
        expect<BuildOptions['surface']>().type.not.toBeAssignableFrom<undefined>();
    });

    test('publish option mapping requires completed dependency groups and closure', function () {
        type Dependencies = Parameters<BuildOptionsForPackage>[1];
        expect<Dependencies>().type.not.toBeAssignableFrom<ReadonlyMap<string, never>>();
        expect<Dependencies>().type.not.toBeAssignableFrom<{
            readonly bundleDependencies: readonly [];
            readonly bundlePeerDependencies: readonly [];
        }>();
    });

    test('scheduled file-only build and link options cannot contain roots', function () {
        type FilesOnly = { readonly surface: { readonly mode: 'files'; }; };
        type Build = Extract<ReturnType<BuildOptionsForPackage>, FilesOnly>;
        type Link = Extract<ReturnType<typeof configurationToResolveAndLinkOptions>, FilesOnly>;
        type ConfiguredRoot = { readonly main: { readonly javaScript: '/source/main.js'; }; };

        expect<Build['roots']>().type.toBeAssignableFrom<Readonly<Record<string, never>>>();
        expect<Link['roots']>().type.toBeAssignableFrom<Readonly<Record<string, never>>>();
        expect<Build['roots']>().type.not.toBeAssignableFrom<ConfiguredRoot>();
        expect<Link['roots']>().type.not.toBeAssignableFrom<ConfiguredRoot>();
    });

    test('final publication can use only the prepared package and its destination', function () {
        type Publish = PackageProcessor['publishPreparedPackage'];
        type Options = Parameters<Publish>[0];
        type Finalized = Awaited<ReturnType<Publish>>;
        type Sent = Exclude<Finalized, { readonly status: 'already-published'; }>;

        expect<keyof Options>().type.toBe<'buildOptions' | 'stage'>();
        expect<keyof Options['buildOptions']>().type.toBe<'name' | 'publishSettings' | 'registrySettings'>();
        expect<Parameters<Publish>[1]>().type.not.toBeAssignableFrom<Sent>();
        expect<Sent['publication']['type']>().type.toBe<'published' | 'staged'>();
    });

    test('first publication contains only added files and unchanged releases contain no file changes', function () {
        type FirstPublish = Extract<PackageReleaseDiff, { readonly state: 'first-publish'; }>;
        type Unchanged = Extract<PackageReleaseDiff, { readonly state: 'unchanged'; }>;
        expect<FirstPublish['files']['removed']>().type.toBe<readonly []>();
        expect<FirstPublish['files']['modified']>().type.toBe<readonly []>();
        expect<FirstPublish['previousVersionLabel']>().type.toBe<'(unpublished)'>();
        expect<FirstPublish['versionTransition']>().type.not.toBeAssignableFrom<'1.0.0 -> 1.0.1'>();
        expect<Unchanged['files']['added']>().type.toBe<readonly []>();
    });

    test('restricted publish settings disallow provenance on structurally wider values', function () {
        expect<PublishSettings>().type.not.toBeAssignableFrom<{
            readonly access: 'restricted';
            readonly provenance: { readonly type: 'automatic'; };
        }>();
    });
});
