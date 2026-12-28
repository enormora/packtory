import assert from 'node:assert';
import { suite, test } from 'mocha';
import { Result } from 'true-myth';
import { inspectWorkspace } from '../test-libraries/workspace-inspector.ts';
import { analyzedBundle, analyzedBundleResource } from '../test-libraries/bundle-fixtures.ts';
import {
    baseOptions,
    createDependencies,
    makeResolvedPackage,
    packEmitterInput,
    validatePackFixtureConfiguration,
    validatedWithPackages,
    type PackEmitterInput
} from '../test-libraries/packtory-pack-test-support.ts';
import { createProgressBroadcaster } from '../progress/progress-broadcaster.ts';
import { createVersionManager } from '../version-manager/manager.ts';
import type { ResolvedPackage } from './resolved-package.ts';
import { createRunPackAllValidated, createRunPackValidated } from './packtory-pack.ts';

const packAllOptions = { outputPath: '/out', version: baseOptions.version, vendorDependencies: true };

function basePackage(): ResolvedPackage {
    return {
        ...makeResolvedPackage({ name: 'base' }),
        analyzedBundle: analyzedBundle({
            name: 'base',
            contents: [
                analyzedBundleResource('/source/index.js', { targetFilePath: 'index.js' }),
                analyzedBundleResource('/source/rules.js', { targetFilePath: 'rules.js' }),
                analyzedBundleResource('/source/rules.d.ts', { targetFilePath: 'rules.d.ts' })
            ]
        })
    };
}

function consumerPackage(content: string): ResolvedPackage {
    const consumer = makeResolvedPackage({
        name: 'consumer',
        bundleDependencyNames: [ 'base' ],
        bundleDependencies: [ { name: 'base' } ]
    });
    return {
        ...consumer,
        analyzedBundle: analyzedBundle({
            name: 'consumer',
            linkedBundleDependencies: consumer.analyzedBundle.linkedBundleDependencies,
            contents: [ analyzedBundleResource('/source/index.js', { content }) ]
        })
    };
}

function resolveWithConsumerSource(content: string): () => Promise<Result<readonly ResolvedPackage[], never>> {
    const packages = Result.ok([ basePackage(), consumerPackage(content) ]);
    return async function () {
        return packages;
    };
}

async function packPublicModuleFixture(packageName: string, vendorDependencies: boolean): Promise<PackEmitterInput> {
    const { dependencies, fakes } = createDependencies({
        resolveResult: Result.ok([ basePackage(), consumerPackage('import "base/rules.js";') ])
    });
    const runPack = createRunPackValidated({
        ...dependencies,
        versionManager: createVersionManager({
            inspectWorkspace,
            progressBroadcaster: createProgressBroadcaster().provider
        })
    });
    const result = await runPack(
        validatePackFixtureConfiguration(),
        { ...baseOptions, packageName, vendorDependencies },
        fakes.resolveAndLinkAll
    );
    assert.strictEqual(result.isOk, true);
    return packEmitterInput(fakes.packEmitterPack);
}

suite('packtory-pack public modules', function () {
    test('exposes sibling-used modules in the packed package manifest', async function () {
        const packed = await packPublicModuleFixture('base', false);
        assert.partialDeepStrictEqual(JSON.parse(packed.bundle.manifestFile.content), {
            exports: { './rules.js': { import: './rules.js' } }
        });
    });

    test('exposes sibling-used modules in vendored bundle manifests', async function () {
        const packed = await packPublicModuleFixture('consumer', true);
        const manifest = packed.extraFiles.find(function (file) {
            return file.filePath === 'node_modules/base/package.json';
        });
        assert.notStrictEqual(manifest, undefined);
        assert.partialDeepStrictEqual(JSON.parse(manifest?.content ?? '{}'), {
            exports: { './rules.js': { import: './rules.js' } }
        });
    });

    test('updates public-module exports for each pack-all operation', async function () {
        const { dependencies, fakes } = createDependencies({});
        const runPackAll = createRunPackAllValidated({
            ...dependencies,
            versionManager: createVersionManager({
                inspectWorkspace,
                progressBroadcaster: createProgressBroadcaster().provider
            })
        });
        const configuration = validatedWithPackages([ 'base', 'consumer' ]);
        const used = await runPackAll(
            configuration,
            packAllOptions,
            resolveWithConsumerSource('import "base/rules.js";')
        );
        const unused = await runPackAll(
            configuration,
            packAllOptions,
            resolveWithConsumerSource('export const name = "consumer";')
        );
        assert.strictEqual(used.isOk && unused.isOk, true);

        const [
            first,
            second
        ] = fakes
            .packEmitterPack
            .args
            .map(function (call) {
                return call[0] as PackEmitterInput;
            })
            .filter(function (artifact) {
                return artifact.outputPath === '/out/base';
            });
        assert.ok(first !== undefined && second !== undefined);
        assert.partialDeepStrictEqual(JSON.parse(first.bundle.manifestFile.content), {
            exports: { './rules.js': { import: './rules.js' } }
        });
        assert.strictEqual(
            Object.hasOwn(
                (JSON.parse(second.bundle.manifestFile.content) as {
                    readonly exports: Readonly<Record<string, unknown>>;
                })
                    .exports,
                './rules.js'
            ),
            false
        );
    });
});
