import assert from 'node:assert';
import fastCheck from 'fast-check';
import { suite, test } from 'mocha';
import { hasProp as hasProperty } from 'remeda';
import { additionalPackageManifestAttributesSchema } from '../../configuration/additional-package-manifest-attributes-schema.ts';
import { isForbiddenAdditionalPackageManifestAttributeName } from '../../configuration/package-manifest.ts';
import type { PublishedPackageManifest } from '../../published-package/published-package.ts';
import { buildPackageManifest, type PackageManifestFields } from './builder.ts';

const packageNameArbitrary = fastCheck.stringMatching(/^[a-z][\da-z-]{0,7}$/u);
const filePathArbitrary = fastCheck.stringMatching(/^[a-z][\da-z-]{0,7}\.(?:js|d\.ts)$/u);
const versionArbitrary = fastCheck
    .tuple(
        fastCheck.integer({ min: 0, max: 9 }),
        fastCheck.integer({ min: 0, max: 9 }),
        fastCheck.integer({ min: 0, max: 9 })
    )
    .map(function ([ major, minor, patch ]) {
        return `${major}.${minor}.${patch}`;
    });
const dependencyRecordArbitrary = fastCheck.dictionary(packageNameArbitrary, versionArbitrary, { maxKeys: 3 });
const additionalAttributeKeyArbitrary = fastCheck.stringMatching(/^[a-z][\da-z-]{0,10}$/u).filter(function (key) {
    return !isForbiddenAdditionalPackageManifestAttributeName(key);
});

const additionalAttributesArbitrary = fastCheck
    .dictionary(additionalAttributeKeyArbitrary, fastCheck.jsonValue(), { maxKeys: 3 })
    .map(function (attributes) {
        return additionalPackageManifestAttributesSchema.parse(attributes);
    });

type PackageManifest = PublishedPackageManifest;

const bundleArbitrary: fastCheck.Arbitrary<PackageManifestFields> = fastCheck
    .record({
        name: packageNameArbitrary,
        version: versionArbitrary,
        dependencies: dependencyRecordArbitrary,
        peerDependencies: dependencyRecordArbitrary,
        additionalAttributes: additionalAttributesArbitrary,
        packageType: fastCheck.constant<'module'>('module'),
        mainTargetFilePath: filePathArbitrary,
        typesTargetFilePath: fastCheck.option(fastCheck.stringMatching(/^[a-z][\da-z-]{0,7}\.d\.ts$/u), {
            nil: undefined
        })
    })
    .filter(function (bundle) {
        return Object.keys(bundle.dependencies).every(function (name) {
            return !hasProperty(bundle.peerDependencies, name);
        });
    })
    .map(function (bundle): PackageManifestFields {
        return {
            name: bundle.name,
            version: bundle.version,
            dependencies: bundle.dependencies,
            peerDependencies: bundle.peerDependencies,
            additionalAttributes: bundle.additionalAttributes,
            exportsField: {
                '.': {
                    import: `./${bundle.mainTargetFilePath}`,
                    ...bundle.typesTargetFilePath === undefined ? {} : { types: `./${bundle.typesTargetFilePath}` }
                }
            },
            packageType: bundle.packageType,
            sideEffectsField: undefined
        };
    });

function assertManifestDependencyGroup(
    manifest: PackageManifest,
    fieldName: 'dependencies' | 'peerDependencies',
    expected: Readonly<Record<string, string>>
): void {
    if (Object.keys(expected).length === 0) {
        assert.strictEqual(Object.hasOwn(manifest, fieldName), false);
        return;
    }
    assert.deepStrictEqual(manifest[fieldName], expected);
}

suite('builder', function () {
    test('buildPackageManifest() keeps generated manifest fields coherent with the bundle inputs', function () {
        fastCheck.assert(
            fastCheck.property(bundleArbitrary, function (bundle) {
                const manifest = buildPackageManifest(bundle);

                assert.partialDeepStrictEqual(manifest, {
                    name: bundle.name,
                    version: bundle.version,
                    exports: bundle.exportsField,
                    type: bundle.packageType
                });
                assertManifestDependencyGroup(manifest, 'dependencies', bundle.dependencies);
                assertManifestDependencyGroup(manifest, 'peerDependencies', bundle.peerDependencies);
            })
        );
    });

    test('buildPackageManifest() preserves additional attributes without leaking dependency groups into each other', function () {
        fastCheck.assert(
            fastCheck.property(bundleArbitrary, function (bundle) {
                const manifest = buildPackageManifest(bundle);

                Object.entries(bundle.additionalAttributes).forEach(function ([ key, value ]) {
                    assert.deepStrictEqual(manifest[key], value);
                });

                Object.keys(bundle.dependencies).forEach(function (dependencyName) {
                    assert.strictEqual(hasProperty(manifest.peerDependencies ?? {}, dependencyName), false);
                });
                Object.keys(bundle.peerDependencies).forEach(function (dependencyName) {
                    assert.strictEqual(hasProperty(manifest.dependencies ?? {}, dependencyName), false);
                });
            })
        );
    });
});
