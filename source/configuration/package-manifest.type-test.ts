import { expect, test } from 'tstyche';
import type { AdditionalPackageManifestAttributes } from './package-manifest.ts';

test('additional manifest attributes cannot override generated fields', function () {
    expect<AdditionalPackageManifestAttributes>().type.toBeAssignableFrom<{ readonly customField: true; }>();
    expect<AdditionalPackageManifestAttributes>().type.not.toBeAssignableFrom<{ readonly name: string; }>();
    expect<AdditionalPackageManifestAttributes>().type.not.toBeAssignableFrom<{ readonly version: string; }>();
    expect<AdditionalPackageManifestAttributes>().type.not.toBeAssignableFrom<{
        readonly dependencies: Readonly<Record<string, string>>;
    }>();
});
