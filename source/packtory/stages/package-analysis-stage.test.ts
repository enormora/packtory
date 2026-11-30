import assert from 'node:assert';
import { suite, test } from 'mocha';
import { bindFixtureRoots } from '../../test-libraries/bundle-fixtures.ts';
import { mapDependencyGenerations } from '../../directed-graph/graph.ts';
import type {
    AnalyzedBundle,
    DeadCodeEliminator,
    EliminationInput
} from '../../dead-code-eliminator/analyzed-bundle.ts';
import {
    createAnalyzedBundle,
    createLinkedBundle,
    createTransferableFile
} from '../../test-libraries/package-processor-test-support.ts';
import { resolvedPublishPackageFixture } from '../../test-libraries/publish-stage-fixtures.ts';
import { packageConfigurationFixture, validConfigurationFixture } from '../../test-libraries/configuration-fixtures.ts';
import { analyzePartialResolution } from './package-analysis-stage.ts';
import type { LinkedPackage } from './package-resolution-stage.ts';

function linkedPackageNamed(name: string): LinkedPackage {
    const { packagePlan, resolveOptions } = resolvedPublishPackageFixture(name);
    return { linkedBundle: createLinkedBundle(name), resolveOptions, packagePlan };
}

type EliminationBehavior = (input: EliminationInput) => AnalyzedBundle;

function stubEliminator(analyze: EliminationBehavior): DeadCodeEliminator {
    return {
        eliminateEmptySchedule() {
            return [];
        },
        async eliminateGenerations(generations) {
            return mapDependencyGenerations(generations, function (input) {
                return { input, bundle: analyze(input) };
            });
        }
    };
}

type CapturedTransformationsEnabled = {
    readonly eliminator: DeadCodeEliminator;
    readonly getObserved: () => unknown;
};

function captureTransformationsEnabled(): CapturedTransformationsEnabled {
    let observed: unknown = null;
    const eliminator = stubEliminator(function (input) {
        observed = input.deadCodeElimination.enabled;
        return createAnalyzedBundle(input.bundle.name);
    });
    return {
        eliminator,
        getObserved() {
            return observed;
        }
    };
}

suite('package-analysis-stage', function () {
    test('analyzePartialResolution returns an empty array when no linked packages are given', async function () {
        const result = await analyzePartialResolution(
            {
                deadCodeEliminator: stubEliminator(function (input) {
                    return createAnalyzedBundle(input.bundle.name);
                })
            },
            []
        );

        assert.deepStrictEqual(result, []);
    });

    test('analyzePartialResolution passes each linked bundle into the dead-code eliminator', async function () {
        const linkedPackage = linkedPackageNamed('package-a');
        const analyzed = createAnalyzedBundle();
        const eliminator = stubEliminator(function (input) {
            assert.strictEqual(input.bundle, linkedPackage.linkedBundle);
            return analyzed;
        });

        const result = await analyzePartialResolution(
            { deadCodeEliminator: eliminator },
            [ [ linkedPackage ] ]
        );

        assert.strictEqual(result.length, 1);
        assert.strictEqual(result[0]?.[0]?.analyzedBundle, analyzed);
    });

    test('analyzePartialResolution seeds every root of a validated explicit surface', async function () {
        const base = linkedPackageNamed('package-a');
        const layout = validConfigurationFixture({
            packages: [
                packageConfigurationFixture({
                    name: 'package-a',
                    roots: {
                        module: { javaScript: 'module.js', declarationFile: 'module.d.ts' },
                        command: { javaScript: 'command.js' },
                        internal: { javaScript: 'internal.js' }
                    },
                    packageInterface: {
                        modules: [ { root: 'module', export: '.' } ],
                        executables: [ { root: 'command', name: 'command' } ],
                        privateRoots: [ 'internal' ]
                    }
                })
            ]
        });
        const { packagePlan } = layout.dependencyTopology.generations[0][0];
        const { packageConfiguration } = packagePlan;
        const linkedBundle = bindFixtureRoots({
            ...base.linkedBundle,
            surface: packageConfiguration.surface,
            roots: {
                module: {
                    javaScript: createTransferableFile('/source/module.js', 'module.js'),
                    declarationFile: createTransferableFile('/source/module.d.ts', 'module.d.ts')
                },
                command: { javaScript: createTransferableFile('/source/command.js', 'command.js') },
                internal: { javaScript: createTransferableFile('/source/internal.js', 'internal.js') }
            }
        });
        const eliminator = stubEliminator(function (input) {
            assert.deepStrictEqual(
                input.entryPointFilePaths,
                new Set([
                    'module.js',
                    'module.d.ts',
                    'command.js',
                    'internal.js'
                ])
            );
            return createAnalyzedBundle(input.bundle.name);
        });

        await analyzePartialResolution(
            { deadCodeEliminator: eliminator },
            [ [ { ...base, linkedBundle, packagePlan } ] ]
        );
    });

    test('analyzePartialResolution seeds each package with its own emitted substitution-public files', async function () {
        const baseProvider = linkedPackageNamed('package-a');
        const provider: typeof baseProvider = {
            ...baseProvider,
            linkedBundle: {
                ...baseProvider.linkedBundle,
                contents: [ {
                    fileDescription: createTransferableFile('/provider/feature.js', 'public/feature.js'),
                    directDependencies: new Set<string>(),
                    moduleReferences: [],
                    isExplicitlyIncluded: false,
                    isSubstituted: false
                } ]
            }
        };
        const consumer = {
            ...linkedPackageNamed('consumer'),
            linkedBundle: {
                ...createLinkedBundle('consumer'),
                substitutedInputFilePathsByPackageName: new Map([
                    [ 'package-a', new Set([ '/provider/feature.js', '/provider/feature.d.ts' ]) ]
                ])
            }
        };
        const eliminator = stubEliminator(function (input) {
            const expectedPaths = new Set(
                input.bundle.name === provider.resolveOptions.name
                    ? [ 'entry.js', 'public/feature.js', 'public/feature.d.ts' ]
                    : [ 'entry.js' ]
            );
            assert.deepStrictEqual(input.entryPointFilePaths, expectedPaths);
            return createAnalyzedBundle(input.bundle.name);
        });

        const generations = await analyzePartialResolution(
            { deadCodeEliminator: eliminator },
            [ [ provider ], [ consumer ] ]
        );

        assert.deepStrictEqual(
            generations.map(function (generation) {
                return generation.map(function (resolved) {
                    return resolved.resolveOptions.name;
                });
            }),
            [ [ provider.resolveOptions.name ], [ consumer.resolveOptions.name ] ]
        );
    });

    test('analyzePartialResolution preserves explicitly disabled transformations', async function () {
        const { eliminator, getObserved } = captureTransformationsEnabled();

        const linkedPackage = linkedPackageNamed('package-a');
        await analyzePartialResolution(
            { deadCodeEliminator: eliminator },
            [ [ {
                ...linkedPackage,
                resolveOptions: { ...linkedPackage.resolveOptions, deadCodeElimination: { enabled: false } }
            } ] ]
        );

        assert.strictEqual(getObserved(), false);
    });

    test('analyzePartialResolution enables transformations by default when no dead-code-elimination settings are configured', async function () {
        const { eliminator, getObserved } = captureTransformationsEnabled();

        await analyzePartialResolution(
            { deadCodeEliminator: eliminator },
            [ [ linkedPackageNamed('package-a') ] ]
        );

        assert.strictEqual(getObserved(), true);
    });
});
