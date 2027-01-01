import assert from 'node:assert';
import { suite, test } from 'mocha';
import { analyzedBundle, analyzedBundleResource } from '../../test-libraries/bundle-fixtures.ts';
import { createVersionProviderContext, type VersionProviderOptions } from './version-provider-context.ts';

const readableAttributionDependencies = {
    fileManager: {
        async checkReadability() {
            return { isReadable: true };
        },
        async readFile() {
            return '';
        }
    },
    repositoryFolder: '/'
};

function providerVersioningOptions(overrides: Partial<VersionProviderOptions>): VersionProviderOptions {
    return {
        additionalChangelogSourceFiles: { packageFiles: [], sharedFiles: [] },
        additionalPackageManifestAttributes: {},
        ignoredAttributionPaths: [],
        mainPackageManifest: { type: 'module' },
        registrySettings: {},
        versioning: {
            automatic: false,
            provideVersion() {
                return '1.0.0';
            }
        },
        ...overrides
    };
}

suite('version-provider-context', function () {
    test('does not calculate targetSourceFiles when versioning has no provider', async function () {
        const context = await createVersionProviderContext(
            {
                fileManager: {
                    async checkReadability() {
                        throw new Error('file manager should not be used');
                    },
                    async readFile() {
                        throw new Error('file manager should not be used');
                    }
                },
                repositoryFolder: '/'
            },
            analyzedBundle({ contents: [ analyzedBundleResource('/source/index.js') ] }),
            providerVersioningOptions({
                ignoredAttributionPaths: [ 'CHANGELOG.md' ],
                versioning: { automatic: true }
            }),
            { changedManifestFields: [ 'engines' ], stage: false }
        );

        assert.deepStrictEqual(context, {
            changedManifestFields: [ 'engines' ],
            ignoredAttributionPaths: [ 'CHANGELOG.md' ],
            registrySettings: {},
            stage: false,
            targetSourceFiles: []
        });
    });

    test('includes generated manifest attribution files for provider versioning', async function () {
        const context = await createVersionProviderContext(
            readableAttributionDependencies,
            analyzedBundle({ contents: [ analyzedBundleResource('/source/index.js') ] }),
            providerVersioningOptions({
                additionalChangelogSourceFiles: { packageFiles: [], sharedFiles: [ 'package-lock.json' ] },
                ignoredAttributionPaths: [ 'CHANGELOG.md' ],
                mainPackageManifest: { type: 'module', dependencies: { commander: '^14.0.0' } }
            }),
            { changedManifestFields: [ 'engines' ], stage: false }
        );

        assert.deepStrictEqual(context.targetSourceFiles, [ 'package-lock.json', 'package.json', 'source/index.js' ]);
    });

    test('includes additional package json attributes as generated manifest attribution inputs', async function () {
        const context = await createVersionProviderContext(
            readableAttributionDependencies,
            analyzedBundle({ contents: [] }),
            providerVersioningOptions({
                additionalPackageManifestAttributes: { engines: { node: '^24.0.0' } }
            }),
            { changedManifestFields: [ 'engines' ], stage: false }
        );

        assert.deepStrictEqual(context.targetSourceFiles, [ 'package.json' ]);
    });
});
