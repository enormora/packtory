import type { Except } from 'type-fest';
import type { z } from 'zod/mini';
import { expect, test } from 'tstyche';
import type { PackageBeforeScheduling, PackageConfiguration, ParsedPackageConfiguration } from './configuration.ts';
import type { PackageDependencyRoster } from './dependency-existence-validation.ts';
import { packtoryConfigurationSchema } from './packtory-configuration-schema.ts';
import type { packtoryConfigurationWithoutRegistrySchema } from './packtory-configuration-without-registry-schema.ts';
import type { registrySettingsSchema } from './registry-settings.ts';
import type { VersionProvider } from './manual-versioning-settings.ts';
import type { VersioningSettings } from './versioning-settings.ts';

test('preserves configuration schema introspection types', function () {
    expect<typeof packtoryConfigurationSchema.def.left['_zod']['config']>().type.toBe<z.core.$strip>();
    expect(packtoryConfigurationSchema.def.right).type.toBe<typeof packtoryConfigurationWithoutRegistrySchema>();
    expect(packtoryConfigurationSchema.def.left.shape.registrySettings.def.innerType).type.toBe<
        typeof registrySettingsSchema
    >();
});

test('parsed packages are narrowed only after root validation', function () {
    type ConflictingRootSettings = {
        readonly name: string;
        readonly roots: Readonly<Record<string, never>>;
        readonly defaultModuleRoot: 'main';
        readonly packageInterface: { readonly modules: readonly [{ readonly root: 'main'; readonly export: '.'; }]; };
    };

    expect<ParsedPackageConfiguration>().type.toBeAssignableFrom<ConflictingRootSettings>();
    expect<PackageConfiguration>().type.not.toBeAssignableFrom<ConflictingRootSettings>();
});

test('versioning modes exclude settings that belong to a different mode', function () {
    expect<VersioningSettings>().type.not.toBeAssignableFrom<{
        readonly automatic: true;
        readonly version: '1.0.0';
    }>();
    expect<VersioningSettings>().type.not.toBeAssignableFrom<{
        readonly automatic: false;
        readonly version: '1.0.0';
        readonly provideVersion: VersionProvider;
    }>();
});

test('scheduling accepts only the resolved package surface', function () {
    type SchedulingSettings = Except<PackageBeforeScheduling, 'defaultModuleRoot' | 'packageInterface'>;
    expect<PackageBeforeScheduling>().type.not.toBeAssignableFrom<
        SchedulingSettings & { readonly defaultModuleRoot: 'main'; }
    >();
    expect<PackageBeforeScheduling>().type.not.toBeAssignableFrom<
        SchedulingSettings & {
            readonly packageInterface: {
                readonly modules: readonly [{ readonly root: 'main'; readonly export: '.'; }];
            };
        }
    >();
});

test('scheduled file-only packages cannot carry configured roots', function () {
    type SchedulingSettings = Except<PackageBeforeScheduling, 'roots' | 'surface'>;
    expect<PackageBeforeScheduling>().type.not.toBeAssignableFrom<
        SchedulingSettings & {
            readonly roots: { readonly main: { readonly javaScript: 'index.js'; }; };
            readonly surface: { readonly mode: 'files'; };
        }
    >();
});

test('scheduling requires packages whose dependency names are bound', function () {
    type SchedulingInput = PackageDependencyRoster<PackageBeforeScheduling>;
    expect<SchedulingInput>().type.not.toBeAssignableFrom<readonly PackageBeforeScheduling[]>();
    expect<SchedulingInput>().type.not.toBeAssignableFrom<Pick<SchedulingInput, 'packages'>>();
    expect<SchedulingInput['packages']>().type.not.toBeAssignableFrom<readonly []>();
});
