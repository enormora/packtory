import assert from 'node:assert';
import {
    assert as assertProperty,
    boolean,
    constant,
    integer,
    oneof,
    pre,
    property as defineProperty,
    string,
    stringMatching
} from 'fast-check';
import { suite, test } from 'mocha';
import { validateConfiguration } from './validation.ts';

const packageNameArbitrary = stringMatching(/^[a-z][\da-z-]{0,7}$/u);

type GeneratedPackageConfiguration = {
    readonly name: string;
    readonly sourcesFolder: string;
    readonly mainPackageManifest: { readonly type: 'module'; };
    readonly roots: { readonly main: { readonly javaScript: string; }; };
};

function createValidPackage(name: string): GeneratedPackageConfiguration {
    return {
        name,
        sourcesFolder: `/source/${name}`,
        mainPackageManifest: { type: 'module' },
        roots: { main: { javaScript: `${name}.js` } }
    };
}

suite('validation', function () {
    test('validateConfiguration() returns Result.err for malformed non-config values', async function () {
        const validationProperty = defineProperty(
            oneof(
                boolean(),
                integer(),
                string(),
                constant(null),
                constant(undefined)
            ),
            function (value) {
                const result = validateConfiguration(value);
                assert.strictEqual(result.isErr, true);
            }
        );
        await assertProperty(
            validationProperty
        );
    });

    test('validateConfiguration() rejects configs with missing bundle dependencies', async function () {
        await assertProperty(
            defineProperty(
                packageNameArbitrary,
                packageNameArbitrary,
                function (packageName, missingDependencyName) {
                    pre(packageName !== missingDependencyName);

                    const result = validateConfiguration({
                        registrySettings: { authentication: { type: 'bearer-token', token: 'token' } },
                        packages: [
                            {
                                ...createValidPackage(packageName),
                                bundleDependencies: [ missingDependencyName ]
                            }
                        ]
                    });

                    assert.strictEqual(result.isErr, true);
                }
            )
        );
    });

    test('validateConfiguration() rejects duplicate package definitions and cyclic dependencies', async function () {
        await assertProperty(
            defineProperty(packageNameArbitrary, packageNameArbitrary, function (firstName, secondName) {
                pre(firstName !== secondName);

                const duplicateResult = validateConfiguration({
                    registrySettings: { authentication: { type: 'bearer-token', token: 'token' } },
                    packages: [ createValidPackage(firstName), createValidPackage(firstName) ]
                });
                assert.strictEqual(duplicateResult.isErr, true);

                const cyclicResult = validateConfiguration({
                    registrySettings: { authentication: { type: 'bearer-token', token: 'token' } },
                    packages: [
                        {
                            ...createValidPackage(firstName),
                            bundleDependencies: [ secondName ]
                        },
                        {
                            ...createValidPackage(secondName),
                            bundleDependencies: [ firstName ]
                        }
                    ]
                });
                assert.strictEqual(cyclicResult.isErr, true);
            })
        );
    });
});
