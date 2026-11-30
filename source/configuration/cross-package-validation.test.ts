import assert from 'node:assert';
import { suite, test } from 'mocha';
import type { PackageConfiguration } from './configuration.ts';
import { validateDuplicatePackages } from './cross-package-validation.ts';

function packageConfiguration(name: string): PackageConfiguration {
    return { name, roots: { main: { javaScript: 'index.js' } }, sourcesFolder: 'source' };
}

suite('cross-package-validation', function () {
    test('validateDuplicatePackages returns no issues when every package has a unique name', function () {
        assert.deepStrictEqual(validateDuplicatePackages([ packageConfiguration('a'), packageConfiguration('b') ]), []);
    });

    test('validateDuplicatePackages reports each duplicated package name once', function () {
        assert.deepStrictEqual(
            validateDuplicatePackages([
                packageConfiguration('a'),
                packageConfiguration('a'),
                packageConfiguration('b')
            ]),
            [ 'Duplicate package definition with the name "a"' ]
        );
    });
});
