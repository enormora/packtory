import { expect, test } from 'tstyche';
import type { PublishedPackage, PublishedPackageManifest } from './published-package.ts';

test('a published bundle carries its roots only in the bound layout', function () {
    expect<keyof PublishedPackage>().type.not.toBeAssignableFrom<'roots'>();
    expect<keyof PublishedPackage>().type.not.toBeAssignableFrom<'surface'>();
});

test('published executable targets are named package-relative paths', function () {
    type ExecutableField = PublishedPackage['executableField'];

    expect<ExecutableField>().type.toBeAssignableFrom<undefined>();
    expect<ExecutableField>().type.toBeAssignableFrom<{ readonly package: './cli.js'; }>();
    expect<ExecutableField>().type.not.toBeAssignableFrom<'./cli.js'>();
    expect<ExecutableField>().type.not.toBeAssignableFrom<boolean>();
    expect<ExecutableField>().type.not.toBeAssignableFrom<readonly string[]>();
    expect<ExecutableField>().type.not.toBeAssignableFrom<{ readonly package: 'cli.js'; }>();
    expect<ExecutableField>().type.not.toBeAssignableFrom<{ readonly package: undefined; }>();
    expect<ExecutableField>().type.not.toBeAssignableFrom<{ readonly package: number; }>();
    expect<PublishedPackageManifest['bin']>().type.toBe<ExecutableField>();
});

test('serialized imports carry the configured import map values', function () {
    expect<PublishedPackageManifest['imports']>().type.toBe<PublishedPackage['importsField']>();
    expect<PublishedPackageManifest['imports']>().type.not.toBeAssignableFrom<boolean>();
});

test('generated dependency versions are strings and additional optional dependency data is JSON', function () {
    expect<PublishedPackageManifest['dependencies']>().type.not.toBeAssignableFrom<{ readonly library: 1; }>();
    expect<PublishedPackageManifest['peerDependencies']>().type.not.toBeAssignableFrom<{ readonly library: 1; }>();
    expect<PublishedPackageManifest['optionalDependencies']>().type.toBeAssignableFrom<{ readonly library: 1; }>();
});
