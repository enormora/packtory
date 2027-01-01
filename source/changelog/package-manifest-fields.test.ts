import assert from 'node:assert';
import { suite, test } from 'mocha';
import { changedPackageManifestFields } from './package-manifest-fields.ts';

function manifestContent(manifest: Readonly<Record<string, unknown>>): string {
    return JSON.stringify(manifest);
}

suite('package-manifest-fields', function () {
    test('names added, changed, and removed fields in sorted order', function () {
        const fields = changedPackageManifestFields(
            manifestContent({ license: 'MIT', engines: { node: '>=22.0.0' }, type: 'module' }),
            manifestContent({ engines: { node: '^22.13.0' }, type: 'module', description: 'added' })
        );

        assert.deepStrictEqual(fields, [ 'description', 'engines', 'license' ]);
    });

    test('names the individual dependencies that changed', function () {
        const fields = changedPackageManifestFields(
            manifestContent({
                dependencies: { changed: '1.0.0', unchanged: '1.0.0' },
                optionalDependencies: { removed: '1.0.0' },
                peerDependencies: { host: '1.0.0' }
            }),
            manifestContent({
                dependencies: { changed: '2.0.0', unchanged: '1.0.0', added: '1.0.0' },
                peerDependencies: { host: '2.0.0' }
            })
        );

        assert.deepStrictEqual(fields, [
            'dependencies.added',
            'dependencies.changed',
            'optionalDependencies.removed',
            'peerDependencies.host'
        ]);
    });

    test('names a dependency field without dependencies as a whole', function () {
        const fields = changedPackageManifestFields(
            manifestContent({ dependencies: null }),
            manifestContent({ dependencies: { react: '19.0.0' } })
        );

        assert.deepStrictEqual(fields, [ 'dependencies', 'dependencies.react' ]);
    });

    test('ignores the order of nested keys', function () {
        const fields = changedPackageManifestFields(
            manifestContent({ exports: { import: './index.js', types: './index.d.ts' } }),
            manifestContent({ exports: { types: './index.d.ts', import: './index.js' } })
        );

        assert.deepStrictEqual(fields, []);
    });

    test('ignores the version because every release changes it', function () {
        const fields = changedPackageManifestFields(
            manifestContent({ version: '1.0.0' }),
            manifestContent({ version: '1.0.1' })
        );

        assert.deepStrictEqual(fields, []);
    });

    test('rejects a manifest that is not an object', function () {
        assert.throws(
            function () {
                changedPackageManifestFields('[]', '{}');
            },
            { message: 'package.json must contain an object' }
        );
    });
});
