import assert from 'node:assert';
import {
    anything,
    array,
    assert as assertProperty,
    boolean,
    constant,
    dictionary,
    integer,
    oneof,
    property as defineProperty,
    string
} from 'fast-check';
import { suite, test } from 'mocha';
import { createConfigurationLoader, type ConfigurationLoader } from './configuration-loader.ts';

async function expectFailure(action: () => Promise<unknown>): Promise<void> {
    try {
        await action();
        assert.fail('Expected the action to throw an error');
    } catch (error: unknown) {
        assert.ok(error instanceof Error);
    }
}

function createLoader(moduleValue: unknown): ConfigurationLoader {
    return createConfigurationLoader({
        currentWorkingDirectory: '/workspace',
        async importModule() {
            return moduleValue;
        }
    });
}

suite('config-loader', function () {
    test('load() rejects malformed module export shapes', async function () {
        const invalidConfigurationValues = oneof(
            boolean(),
            integer(),
            string(),
            constant(null),
            constant(undefined),
            array(anything())
        );
        const configurationProperty = defineProperty(
            invalidConfigurationValues,
            async function (moduleValue) {
                await expectFailure(async function () {
                    await createLoader(moduleValue).load();
                });
            }
        );
        await assertProperty(
            configurationProperty
        );
    });

    test('load() rejects objects without config and buildConfiguration exports', async function () {
        const configurationProperty = defineProperty(
            dictionary(string(), anything(), { maxKeys: 4 }),
            async function (moduleValue) {
                if (
                    [ 'configuration', 'buildConfiguration', 'config', 'buildConfig' ].some(function (name) {
                        return Object.hasOwn(moduleValue, name);
                    })
                ) {
                    return;
                }

                await expectFailure(async function () {
                    await createLoader(moduleValue).load();
                });
            }
        );
        await assertProperty(
            configurationProperty
        );
    });

    test('load() rejects non-function buildConfiguration exports when config is absent', async function () {
        await assertProperty(
            defineProperty(
                anything().filter(function (value) {
                    return typeof value !== 'function';
                }),
                async function (buildConfiguration) {
                    await expectFailure(async function () {
                        await createLoader({ buildConfiguration }).load();
                    });
                }
            )
        );
    });
});
