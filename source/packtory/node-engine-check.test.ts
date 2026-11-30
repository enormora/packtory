import assert from 'node:assert';
import { suite, test } from 'mocha';
import { createCheckRunner } from '../checks/check-runner.ts';
import { createAllRules } from '../checks/rules/registry.ts';
import { fakeCheckRuleDependencies } from '../test-libraries/check-fixtures.ts';
import { analyzedBundle, versionedBundleWithManifest } from '../test-libraries/bundle-fixtures.ts';
import { validConfigurationWithoutRegistryFixture } from '../test-libraries/configuration-fixtures.ts';
import { engineFileManager } from '../test-libraries/node-engine-fixtures.ts';
import { createResolveOptions } from '../test-libraries/package-processor-test-support.ts';
import { buildChecksResult } from './resolved-package-checks.ts';

suite('Node engine check preparation', function () {
    test('builds the manifest and supplies the effective source folder when only the engine check is enabled', async function () {
        const rules = createAllRules({
            ...fakeCheckRuleDependencies(),
            fileManager: engineFileManager(
                {
                    '/workspace/node_modules/direct': { version: '1.0.0', engines: { node: '>=24' } }
                },
                {},
                Array.of<string>()
            )
        });
        const result = await buildChecksResult(
            {
                runChecks: createCheckRunner({ rules }),
                versionManager: {
                    addVersionWithSurface(options) {
                        const root = options.bundle.roots.main ?? assert.fail('Expected a configured root');
                        return {
                            manifestSurface: { mode: 'implicit', defaultRootIdentifier: 'main', defaultRoot: root },
                            bundle: {
                                ...versionedBundleWithManifest({ name: options.bundle.name }),
                                packageManifest: {
                                    name: options.bundle.name,
                                    version: options.version,
                                    engines: { node: '>=22' },
                                    dependencies: { direct: '*' }
                                }
                            }
                        };
                    }
                }
            },
            validConfigurationWithoutRegistryFixture({
                checks: { nodeEngineCompatibility: { enabled: true } },
                packages: [ { name: 'root', roots: {} } ]
            }),
            [ {
                analyzedBundle: analyzedBundle({ name: 'root' }),
                resolveOptions: { ...createResolveOptions(), name: 'root', sourcesFolder: '/workspace/source' }
            } ]
        );
        if (result.isOk) {
            assert.fail('Expected an engine compatibility failure');
        }
        assert.deepStrictEqual(result.error, {
            type: 'checks',
            issues: [
                'Package "root" failed Node engine compatibility via root -> direct@1.0.0: ' +
                'engines.node ">=22" is not a subset of ">=24"'
            ]
        });
    });
});
