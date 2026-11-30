import { expect, test } from 'tstyche';
import type { ValidConfigurationResult } from './validation.ts';

test('validated configurations always retain a package source folder', function () {
    type PackageSourceFolders = ValidConfigurationResult['packageSourceFolders'];
    expect<PackageSourceFolders>().type.not.toBeAssignableFrom<readonly []>();
    expect<PackageSourceFolders>().type.toBeAssignableFrom<readonly ['source']>();
});
