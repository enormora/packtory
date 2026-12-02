import assert from 'node:assert';
import { suite, test } from 'mocha';
import { validateVendorEntrySource } from './vendor-entry.ts';

suite('vendor-entry', function () {
    test('accepts a vendored source path that resolves to the package root itself', async function () {
        let requestedPath = '';

        await validateVendorEntrySource(
            {
                async getRealPath(path) {
                    requestedPath = path;
                    return '/source';
                }
            },
            {
                sourceAbsolutePath: '/source',
                sourcePackageRootPath: '/source',
                targetRelativePath: 'node_modules/package',
                isExecutable: true
            }
        );

        assert.strictEqual(requestedPath, '/source');
    });

    test('rejects a vendored source path that resolves outside the package root', async function () {
        await assert.rejects(
            async function () {
                await validateVendorEntrySource(
                    {
                        async getRealPath() {
                            return '/source/package-other/index.js';
                        }
                    },
                    {
                        sourceAbsolutePath: '/source/package/index.js',
                        sourcePackageRootPath: '/source/package',
                        targetRelativePath: 'node_modules/package/index.js',
                        isExecutable: false
                    }
                );
            },
            {
                message: 'Vendored file "/source/package/index.js" resolved outside package root "/source/package"'
            }
        );
    });
});
