import assert from 'node:assert';
import { suite, test } from 'mocha';
import { Maybe } from 'true-myth';
import type { VersionProviderInput } from '../../configuration/manual-versioning-settings.ts';
import {
    determineBuildVersion,
    inferVersionTriggerWithoutBump,
    shouldIncreaseVersion,
    type VersionSelection,
    type VersionProviderContext
} from './version-trigger.ts';

type ManualVersionProvider = (input: VersionProviderInput) => Promise<string> | string;

function automaticOptions(minimumVersion?: string): VersionSelection {
    return { name: 'package-a', versioning: { automatic: true, minimumVersion } };
}

function pinnedOptions(): VersionSelection {
    return { name: 'package-a', versioning: { automatic: false, version: '2.0.0' } };
}

function providerOptions(provideVersion: ManualVersionProvider): VersionSelection {
    return {
        name: 'package-a',
        versioning: { automatic: false, provideVersion }
    };
}

function providerContext(): VersionProviderContext {
    return {
        changedManifestFields: [ 'engines' ],
        ignoredAttributionPaths: [ 'CHANGELOG.md' ],
        registrySettings: { authentication: { type: 'bearer-token', token: 'token' } },
        stage: false,
        targetSourceFiles: [ 'source/index.ts' ]
    };
}

function registerDetermineBuildVersionTests(): void {
    test('determineBuildVersion returns the current version when the registry already has one', async function () {
        assert.strictEqual(
            await determineBuildVersion(Maybe.just('1.0.0'), automaticOptions(), providerContext()),
            '1.0.0'
        );
    });

    test('determineBuildVersion returns the pinned version when automatic is disabled and no current version exists', async function () {
        assert.strictEqual(
            await determineBuildVersion(Maybe.nothing<string>(), pinnedOptions(), providerContext()),
            '2.0.0'
        );
    });

    test('determineBuildVersion returns the minimum version when automatic is enabled and no current version exists', async function () {
        assert.strictEqual(
            await determineBuildVersion(Maybe.nothing<string>(), automaticOptions('0.1.0'), providerContext()),
            '0.1.0'
        );
    });

    test('determineBuildVersion defaults to "0.0.0" when automatic and no minimum version is set', async function () {
        assert.strictEqual(
            await determineBuildVersion(Maybe.nothing<string>(), automaticOptions(), providerContext()),
            '0.0.0'
        );
    });

    test('determineBuildVersion calls async manual providers with package attribution context', async function () {
        const providerInput: unknown[] = [];
        const version = await determineBuildVersion(
            Maybe.just('1.0.0'),
            providerOptions(async function (input) {
                providerInput.push(input);
                return '1.0.1';
            }),
            providerContext()
        );

        assert.strictEqual(version, '1.0.1');
        assert.deepStrictEqual(providerInput, [
            {
                packageName: 'package-a',
                currentVersion: '1.0.0',
                changedManifestFields: [ 'engines' ],
                ignoredAttributionPaths: [ 'CHANGELOG.md' ],
                registrySettings: { authentication: { type: 'bearer-token', token: 'token' } },
                stage: false,
                targetSourceFiles: [ 'source/index.ts' ]
            }
        ]);
    });

    test('determineBuildVersion rejects empty provider versions', async function () {
        await assert.rejects(
            async function () {
                await determineBuildVersion(
                    Maybe.just('1.0.0'),
                    providerOptions(function () {
                        return '';
                    }),
                    providerContext()
                );
            },
            { message: 'Manual version provider must return a non-empty string' }
        );
    });
}

function registerVersionTriggerTests(): void {
    test('shouldIncreaseVersion returns false when automatic versioning is disabled', function () {
        assert.strictEqual(shouldIncreaseVersion(Maybe.just('1.0.0'), pinnedOptions()), false);
    });

    test('shouldIncreaseVersion returns true when automatic and the current version is known', function () {
        assert.strictEqual(shouldIncreaseVersion(Maybe.just('1.0.0'), automaticOptions()), true);
    });

    test('shouldIncreaseVersion returns false when automatic and no current version exists but a minimum is set', function () {
        assert.strictEqual(shouldIncreaseVersion(Maybe.nothing<string>(), automaticOptions('0.1.0')), false);
    });

    test('shouldIncreaseVersion returns true when automatic and no current version and no minimum is set', function () {
        assert.strictEqual(shouldIncreaseVersion(Maybe.nothing<string>(), automaticOptions()), true);
    });

    test('inferVersionTriggerWithoutBump returns pinned when automatic versioning is disabled and no bump occurred', function () {
        assert.strictEqual(inferVersionTriggerWithoutBump(Maybe.just('1.0.0'), pinnedOptions()), 'pinned');
    });

    test('inferVersionTriggerWithoutBump returns auto-patch-bump when the current version exists but no bump occurred', function () {
        assert.strictEqual(inferVersionTriggerWithoutBump(Maybe.just('1.0.0'), automaticOptions()), 'auto-patch-bump');
    });

    test('inferVersionTriggerWithoutBump returns minimum when automatic, no current version, and a minimum is configured', function () {
        assert.strictEqual(
            inferVersionTriggerWithoutBump(Maybe.nothing<string>(), automaticOptions('0.1.0')),
            'minimum'
        );
    });

    test('inferVersionTriggerWithoutBump returns initial when automatic and no current version and no minimum is configured', function () {
        assert.strictEqual(inferVersionTriggerWithoutBump(Maybe.nothing<string>(), automaticOptions()), 'initial');
    });
}

suite('version-trigger', function () {
    registerDetermineBuildVersionTests();
    registerVersionTriggerTests();
});
