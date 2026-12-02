import { expect, test } from 'tstyche';
import type { PackageConfiguration } from './configuration.ts';
import type { ValidConfigurationResult } from './validation.ts';

test('validated configurations always retain a package source folder', function () {
    type PackageSourceFolders = ValidConfigurationResult['packageSourceFolders'];
    expect<PackageSourceFolders>().type.not.toBeAssignableFrom<readonly []>();
    expect<PackageSourceFolders>().type.toBeAssignableFrom<readonly ['source']>();
});

test('validated configurations always retain a configured package', function () {
    type Packages = ValidConfigurationResult['packtoryConfiguration']['packages'];
    expect<Packages>().type.not.toBeAssignableFrom<readonly []>();
    expect<Packages[0]>().type.toBe<PackageConfiguration>();
});
