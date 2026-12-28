import assert from 'node:assert';
import { suite, test } from 'mocha';
import { createFakeFileManager } from '../../test-libraries/fake-file-manager.ts';
import { writeCanaryConfigurationOverlay } from './canary-configuration-overlay.ts';

async function loadCanaryConfiguration(overlay: string, configuration: unknown): Promise<unknown> {
    const original = `export const configuration = ${JSON.stringify(configuration)};`;
    const modified = overlay.replace('./packtory.config.canary-original.js', function () {
        return `data:text/javascript,${encodeURIComponent(original)}`;
    });
    const executable = `${modified}\nexport default await buildConfiguration();`;
    const result: unknown = await import(`data:text/javascript,${encodeURIComponent(executable)}`);
    assert.ok(typeof result === 'object' && result !== null && Object.hasOwn(result, 'default'));
    return Reflect.get(result, 'default');
}

suite('canary-config-overlay', function () {
    test('writeCanaryConfigurationOverlay preserves the original file and forces canary settings', async function () {
        const fileManager = createFakeFileManager();
        await writeCanaryConfigurationOverlay({
            canaryName: 'sample',
            cloneFolder: '/clone',
            fileManager,
            mode: 'candidate'
        });
        assert.deepStrictEqual(fileManager.getCopyFileCall(0), {
            from: '/clone/packtory.config.js',
            to: '/clone/packtory.config.canary-original.js'
        });
        const write = fileManager.getWriteFileCall(0);
        assert.strictEqual(write.filePath, '/clone/packtory.config.js');
        assert.match(write.content, /packtory\.config\.canary-original\.js/u);
    });

    for (const mode of [ 'baseline', 'candidate' ] as const) {
        test(`loads legacy purity settings in the ${mode} canary`, async function () {
            const fileManager = createFakeFileManager();
            const commonSettings = { pureImports: [ { from: 'zod/mini' } ], enabled: false };
            const packageSettings = { pureImports: [ { from: 'yoctocolors' } ], enabled: false };
            const configuration = {
                commonPackageSettings: { deadCodeElimination: commonSettings },
                packages: [ { name: 'sample', deadCodeElimination: packageSettings } ]
            };
            await writeCanaryConfigurationOverlay({ canaryName: 'sample', cloneFolder: '/clone', fileManager, mode });
            const result = await loadCanaryConfiguration(fileManager.getWriteFileCall(0).content, configuration);
            const expected = mode === 'baseline'
                ? [ { ...commonSettings, enabled: true }, { ...packageSettings, enabled: true } ]
                : [ { enabled: true }, { enabled: true } ];
            assert.deepStrictEqual(result, {
                commonPackageSettings: { deadCodeElimination: expected[0] },
                packages: [ { name: 'sample', deadCodeElimination: expected[1] } ]
            });
        });
    }

    for (
        const [ mode, canaryName, removesExemption ] of [
            [ 'candidate', 'packtory', true ],
            [ 'baseline', 'packtory', false ],
            [ 'candidate', 'sample', false ]
        ] as const
    ) {
        test(`updates only the obsolete Packtory exemption for ${canaryName} ${mode}`, async function () {
            const fileManager = createFakeFileManager();
            const stale = '/clone/target/build/source/dead-code-eliminator/statement-classifiers.js';
            const required = '/clone/target/build/source/packages/entry-point.js';
            const checks = { noSideEffects: { enabled: true, allowList: [ stale, required ] } };
            await writeCanaryConfigurationOverlay({ canaryName, cloneFolder: '/clone', fileManager, mode });

            const result = await loadCanaryConfiguration(fileManager.getWriteFileCall(0).content, {
                checks,
                packages: [ { name: 'sample' } ]
            });
            assert.deepStrictEqual(result, {
                checks: removesExemption ? { noSideEffects: { enabled: true, allowList: [ required ] } } : checks,
                commonPackageSettings: { deadCodeElimination: { enabled: true } },
                packages: [ { name: 'sample' } ]
            });
        });
    }
});
