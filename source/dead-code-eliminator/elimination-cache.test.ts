import assert from 'node:assert';
import { suite, test } from 'mocha';
import type { Project } from 'ts-morph';
import { z } from 'zod/mini';
import { compilerInputsSchema, observeCompilerInputs } from '../dependency-scanner/compiler-inputs.ts';
import { analyzedBundle, analyzedBundleResource } from '../test-libraries/bundle-fixtures.ts';
import { bundleForCodeFile, inputForBundle } from '../test-libraries/eliminator-test-support.ts';
import {
    withInMemoryCompilerWorkspace,
    type InMemoryCompilerWorkspace
} from '../test-libraries/in-memory-compiler-workspace.ts';
import {
    attachEliminationOutputs,
    collectEliminationOutputs,
    createEliminationCache,
    type CachedEliminationRequest,
    type EliminationCache
} from './elimination-cache.ts';
import { createEliminationStorage, type EliminationStorage } from './elimination-storage.ts';

const input = inputForBundle(bundleForCodeFile({
    name: 'cached-package',
    inputFilePath: '/workspace/index.js',
    targetFilePath: 'index.js',
    content: 'export const original = 0;'
}));

type CachedAnalysisRequest = Pick<CachedEliminationRequest, 'generations'> & {
    readonly analyze: (createProject: () => Project) => Awaited<ReturnType<EliminationCache>>;
};

function workspaceStorage(workspace: InMemoryCompilerWorkspace): EliminationStorage {
    return createEliminationStorage(workspace.folder, workspace.fileManager);
}

function createCache(workspace: InMemoryCompilerWorkspace): (
    request: CachedAnalysisRequest & { readonly identity: string; }
) => ReturnType<EliminationCache> {
    const cache = createEliminationCache({
        async validate(inputs) {
            return workspace.inputValidator.isCurrent(z.parse(compilerInputsSchema, inputs));
        },
        storage: workspaceStorage(workspace)
    });
    return async function (request) {
        return cache({
            ...request,
            async observe() {
                const observation = observeCompilerInputs(workspace.fileSystemHost);
                const outputs = request.analyze(function () {
                    return new workspace.Project({ fileSystem: observation.fileSystemHost });
                });
                return { outputs, inputs: observation.snapshot() };
            },
            report() {
                return undefined;
            }
        });
    };
}

function requestFor(dependencyPath: string): CachedAnalysisRequest {
    return {
        generations: [ [ input ] ],
        analyze(createProject) {
            const dependency = createProject().addSourceFileAtPath(dependencyPath);
            return [ [ analyzedBundle({
                ...input.bundle,
                contents: [
                    analyzedBundleResource('/workspace/index.js', {
                        targetFilePath: 'index.js',
                        content: dependency.getFullText()
                    })
                ],
                sideEffectsField: false
            }) ] ];
        }
    };
}

const storedGenerationsSchema = z.looseObject({ generations: z.array(z.unknown()) });

suite('elimination cache', function () {
    test('reattaches a restored bundle to the current scheduled input', function () {
        const currentInput = { ...input, requestedBy: 'current schedule' };
        const bundle = analyzedBundle({ ...input.bundle, contents: [], sideEffectsField: false });

        assert.deepStrictEqual(
            attachEliminationOutputs([ [ currentInput ] ], [ [ bundle ] ]),
            [ [ { input: currentInput, bundle } ] ]
        );
    });

    test('collects output bundles in generation order', function () {
        const first = analyzedBundle({ name: 'dependency' });
        const second = analyzedBundle({ name: 'consumer' });

        assert.deepStrictEqual(
            collectEliminationOutputs([ [ { input, bundle: first } ], [ { input, bundle: second } ] ]),
            [ [ first ], [ second ] ]
        );
    });

    test('restores a matching result in a separate cache instance', async function () {
        await withInMemoryCompilerWorkspace(async function (workspace) {
            const dependency = await workspace.write('dependency.js', 'export const dependency = 7;');
            const request = { ...requestFor(dependency), identity: 'unchanged-input' };
            const analyzed = await createCache(workspace)(request);

            assert.deepStrictEqual(
                await createCache(workspace)({
                    ...request,
                    analyze() {
                        return assert.fail('cached analysis was rebuilt');
                    }
                }),
                analyzed
            );
        });
    });

    test('reports the analyzed package restored from storage', async function () {
        await withInMemoryCompilerWorkspace(async function (workspace) {
            const dependency = await workspace.write('dependency.js', 'export const value = 7;');
            const request = { ...requestFor(dependency), identity: 'cached-progress' };
            await createCache(workspace)(request);
            const reported: string[] = [];
            const cache = createEliminationCache({
                storage: workspaceStorage(workspace),
                async validate() {
                    return true;
                }
            });
            await cache({
                ...request,
                async observe() {
                    return assert.fail('cached analysis was rebuilt');
                },
                report(outputs) {
                    reported.push(outputs[0][0].name);
                }
            });

            assert.deepStrictEqual(reported, [ 'cached-package' ]);
        });
    });

    test('persists complete results in the versioned cache slot', async function () {
        await withInMemoryCompilerWorkspace(async function (workspace) {
            const dependency = await workspace.write('dependency.js', 'export const value = 7;');
            const identity = 'linked-input';
            await createCache(workspace)({ ...requestFor(dependency), identity });
            const candidate = z.parse(z.object({ identity: z.string() }), await workspaceStorage(workspace).read());

            assert.deepStrictEqual(candidate, { identity });
        });
    });

    test('does not persist results with unverifiable compiler inputs', async function () {
        await withInMemoryCompilerWorkspace(async function (workspace) {
            const dependency = await workspace.write('dependency.js', 'export const value = 7;');
            const storage = workspaceStorage(workspace);
            const cache = createEliminationCache({
                storage,
                async validate(inputs) {
                    return workspace.inputValidator.isCurrent(z.parse(compilerInputsSchema, inputs));
                }
            });
            const request = requestFor(dependency);
            await cache({
                ...request,
                identity: 'linked-input',
                async observe() {
                    const outputs = request.analyze(function () {
                        return new workspace.Project();
                    });
                    return { outputs, inputs: null };
                },
                report() {
                    return undefined;
                }
            });

            assert.strictEqual(await storage.read(), null);
        });
    });

    test('recomputes when an observed compiler file changes', async function () {
        await withInMemoryCompilerWorkspace(async function (workspace) {
            const dependency = await workspace.write('dependency.js', 'export const oldValue = 7;');
            const request = { ...requestFor(dependency), identity: 'unchanged-linked-input' };
            await createCache(workspace)(request);
            const edited = 'export const editedValue = 8;';
            await workspace.write('dependency.js', edited);
            const [ [ updated ] ] = await createCache(workspace)(request);

            assert.strictEqual(updated.contents[0]?.fileDescription.content, edited);
        });
    });

    test('recomputes when the linked input identity changes', async function () {
        await withInMemoryCompilerWorkspace(async function (workspace) {
            const initial = await workspace.write('initial.js', 'export const initial = 7;');
            const replacement = 'export const replacement = 8;';
            const next = await workspace.write('replacement.js', replacement);
            await createCache(workspace)({ ...requestFor(initial), identity: 'first-input' });
            const [ [ updated ] ] = await createCache(workspace)({ ...requestFor(next), identity: 'changed-input' });

            assert.strictEqual(updated.contents[0]?.fileDescription.content, replacement);
        });
    });

    suite('stored generations', function () {
        test('recomputes when the storage holds more generations than requested', async function () {
            await withInMemoryCompilerWorkspace(async function (workspace) {
                const initial = await workspace.write('initial.js', 'export const initial = 7;');
                await createCache(workspace)({ ...requestFor(initial), identity: 'stored-input' });
                const stored = storedGenerationsSchema.parse(await workspaceStorage(workspace).read());
                await workspaceStorage(workspace).write({ ...stored, generations: [ ...stored.generations, [] ] });
                const replacement = 'export const replacement = 8;';
                const next = await workspace.write('replacement.js', replacement);
                const [ [ updated ] ] = await createCache(workspace)({ ...requestFor(next), identity: 'stored-input' });

                assert.strictEqual(updated.contents[0]?.fileDescription.content, replacement);
            });
        });

        for (const generations of [ undefined, [], [ [] ] ]) {
            test(`recomputes with invalid stored generations ${JSON.stringify(generations)}`, async function () {
                await withInMemoryCompilerWorkspace(async function (workspace) {
                    const content = 'export const replacement = 8;';
                    const dependency = await workspace.write('dependency.js', content);
                    await workspaceStorage(workspace).write({
                        identity: 'stored-input',
                        generations,
                        compilerInputs: []
                    });
                    const [ [ updated ] ] = await createCache(workspace)({
                        ...requestFor(dependency),
                        identity: 'stored-input'
                    });

                    assert.strictEqual(updated.contents[0]?.fileDescription.content, content);
                });
            });
        }
    });
});
