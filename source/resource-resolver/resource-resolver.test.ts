import assert from 'node:assert';
import { suite, test } from 'mocha';
import { fake, stub } from 'sinon';
import { packageRoots } from '../package-surface/manifest-surface.ts';
import { assertDeepSubset } from '../test-libraries/deep-subset-assertion.ts';
import {
    createTransferableFile,
    createGraph,
    createResolver,
    baseResolveOptions,
    configureScanForJavaScriptAndDeclarationGraphs,
    configureScanForThreeGraphs,
    configureScanForFourGraphs,
    typedBaseResolveOptions,
    hasContentSourcePath,
    assertPromotedDeclarationScan,
    assertFourthPromotedDeclarationScan,
    generatedManifestFixture,
    findGeneratedManifestResource,
    graphWithGeneratedManifest,
    assertGeneratedManifestResource
} from '../test-libraries/resource-resolver-fixtures.ts';

suite('resource-resolver', function () {
    test('resolve() scans js roots and additional files and returns their file descriptions', async function () {
        const javaScriptGraph = createGraph({
            rootFile: '/source/index.js',
            additionalLocalFiles: [ '/source/internal.js' ]
        });
        const scan = fake.resolves(javaScriptGraph);
        const resolver = createResolver({ scan });

        const result = await resolver.resolve({
            ...baseResolveOptions,
            includeSourceMapFiles: true,
            additionalFiles: [ 'readme.md' ]
        });

        assert.deepStrictEqual(scan.firstCall.args, [
            '/source/index.js',
            '/source',
            {
                includeSourceMapFiles: true,
                resolveDeclarationFiles: false,
                mainPackageManifest: { type: 'module' }
            }
        ]);
        assertDeepSubset(
            { ...result, roots: packageRoots(result.rootLayout).roots },
            {
                name: 'package-a',
                contents: {
                    length: 3
                },
                roots: {
                    main: {
                        javaScript: createTransferableFile('/source/index.js', 'index.js'),
                        declarationFile: undefined
                    }
                }
            }
        );
    });

    test('resolve() keeps declarationFile undefined when a root does not define one', async function () {
        const javaScriptGraph = createGraph({ rootFile: '/source/index.js' });
        const scan = fake.resolves(javaScriptGraph);
        const resolver = createResolver({ scan });

        const result = await resolver.resolve(baseResolveOptions);

        assert.strictEqual(packageRoots(result.rootLayout).roots.main?.declarationFile, undefined);
    });

    test('resolve() synthesizes generated manifest resources instead of reading them from disk', async function () {
        const graph = graphWithGeneratedManifest('/source/index.js', '/source/package.json');
        const { fileManager, resolver } = generatedManifestFixture(graph);

        const result = await resolver.resolve({
            ...baseResolveOptions,
            roots: {
                ...baseResolveOptions.roots,
                manifest: { javaScript: '/source/package.json' }
            },
            mainPackageManifest: { type: 'module' }
        });
        const manifestResource = findGeneratedManifestResource(result);

        assertGeneratedManifestResource(manifestResource);
        assert.deepStrictEqual(
            packageRoots(result.rootLayout).roots.manifest?.javaScript,
            manifestResource.fileDescription
        );
        assert.deepStrictEqual(fileManager.getAllReadFileCalls(), [ { filePath: '/source/index.js' } ]);
    });

    test('resolve() scans declaration roots separately and merges local and external dependencies', async function () {
        const javaScriptGraph = createGraph({
            rootFile: '/source/index.js',
            additionalLocalFiles: [ '/source/shared.js' ],
            externalDependencyName: 'left-pad'
        });
        const declarationGraph = createGraph({
            rootFile: '/source/index.d.ts',
            additionalLocalFiles: [ '/source/shared.js' ],
            externalDependencyName: 'typescript'
        });
        const scan = configureScanForJavaScriptAndDeclarationGraphs(javaScriptGraph, declarationGraph);
        const resolver = createResolver({ scan });

        const result = await resolver.resolve(typedBaseResolveOptions());

        assertDeepSubset(scan, {
            callCount: 2,
            secondCall: {
                arguments: [
                    '/source/index.d.ts',
                    '/source',
                    {
                        includeSourceMapFiles: false,
                        resolveDeclarationFiles: true,
                        mainPackageManifest: { type: 'module' }
                    }
                ]
            }
        });
        assert.deepStrictEqual(
            Array.from(result.externalDependencies.keys()).toSorted(function (left, right) {
                return left.localeCompare(right);
            }),
            [ 'left-pad', 'typescript' ]
        );
        assert.deepStrictEqual(packageRoots(result.rootLayout).roots, {
            main: {
                javaScript: createTransferableFile('/source/index.js', 'index.js'),
                declarationFile: createTransferableFile('/source/index.d.ts', 'index.d.ts')
            }
        });
    });

    suite('promoted declaration companions', function () {
        test('scans readable companions for typed packages', async function () {
            const promotedDeclarationGraph = createGraph({ rootFile: '/source/feature.d.ts' });
            const scan = configureScanForThreeGraphs(
                createGraph({ rootFile: '/source/index.js' }),
                createGraph({ rootFile: '/source/index.d.ts' }),
                promotedDeclarationGraph
            );
            const resolver = createResolver({ readableFiles: [ '/source/feature.d.ts' ], scan });

            const result = await resolver.resolveWithPromotedDeclarationCompanions(
                typedBaseResolveOptions(),
                [ [ '/source/feature.d.ts' ] ]
            );

            assertPromotedDeclarationScan(scan, '/source/feature.d.ts');
            assert.strictEqual(hasContentSourcePath(result, '/source/feature.d.ts'), true);
        });

        test('uses the first readable companion candidate', async function () {
            const scan = configureScanForThreeGraphs(
                createGraph({ rootFile: '/source/index.js' }),
                createGraph({ rootFile: '/source/index.d.ts' }),
                createGraph({ rootFile: '/source/module.d.ts' })
            );
            const resolver = createResolver({ readableFiles: [ '/source/module.d.ts' ], scan });

            await resolver.resolveWithPromotedDeclarationCompanions(
                typedBaseResolveOptions(),
                [ [ '/source/module.d.mts', '/source/module.d.ts' ] ]
            );

            assert.deepStrictEqual(scan.thirdCall.args[0], '/source/module.d.ts');
        });

        test('skips unreadable companions', async function () {
            const scan = configureScanForJavaScriptAndDeclarationGraphs(
                createGraph({ rootFile: '/source/index.js' }),
                createGraph({ rootFile: '/source/index.d.ts' })
            );
            const resolver = createResolver({ scan });

            await resolver.resolveWithPromotedDeclarationCompanions(
                typedBaseResolveOptions(),
                [ [ '/source/feature.d.ts' ] ]
            );

            assert.strictEqual(scan.callCount, 2);
        });

        test('ignores promoted source paths for untyped packages', async function () {
            const scan = fake.resolves(createGraph({ rootFile: '/source/index.js' }));
            const resolver = createResolver({ readableFiles: [ '/source/feature.d.ts' ], scan });

            await resolver.resolveWithPromotedDeclarationCompanions(
                baseResolveOptions,
                [ [ '/source/feature.d.ts' ] ]
            );

            assert.strictEqual(scan.callCount, 1);
        });

        test('scans promoted companions when one root among many has declarations', async function () {
            const scan = configureScanForFourGraphs(
                createGraph({ rootFile: '/source/index.js' }),
                createGraph({ rootFile: '/source/other.js' }),
                createGraph({ rootFile: '/source/index.d.ts' }),
                createGraph({ rootFile: '/source/feature.d.ts' })
            );
            const resolver = createResolver({ readableFiles: [ '/source/feature.d.ts' ], scan });

            await resolver.resolveWithPromotedDeclarationCompanions({
                ...baseResolveOptions,
                roots: {
                    main: { javaScript: '/source/index.js', declarationFile: '/source/index.d.ts' },
                    other: { javaScript: '/source/other.js' }
                }
            }, [ [ '/source/feature.d.ts' ] ]);

            assertFourthPromotedDeclarationScan(scan, '/source/feature.d.ts');
        });
    });

    test('resolve() preserves additional modern roots', async function () {
        const firstGraph = createGraph({ rootFile: '/source/index.js' });
        const secondGraph = createGraph({ rootFile: '/source/feature.js' });
        const scan = stub();
        scan.onFirstCall().resolves(firstGraph);
        scan.onSecondCall().resolves(secondGraph);
        const resolver = createResolver({ scan });

        const result = await resolver.resolve({
            ...baseResolveOptions,
            roots: {
                main: { javaScript: '/source/index.js' },
                feature: { javaScript: '/source/feature.js' }
            }
        });

        assert.deepStrictEqual(packageRoots(result.rootLayout).roots, {
            main: { javaScript: createTransferableFile('/source/index.js', 'index.js'), declarationFile: undefined },
            feature: {
                javaScript: createTransferableFile('/source/feature.js', 'feature.js'),
                declarationFile: undefined
            }
        });
    });

    test('resolve() preserves planned paths and takes executable status from the source file', async function () {
        const isExecutable = fake.resolves(true);
        const readFile = fake.resolves('file content');
        const resolver = createResolver({
            scan: fake.resolves(createGraph({ rootFile: '/source/index.js' })),
            fileReads: { isExecutable, readFile }
        });

        const result = await resolver.resolve({
            ...baseResolveOptions,
            roots: { ...baseResolveOptions.roots, alias: baseResolveOptions.roots.main }
        });

        const { roots } = packageRoots(result.rootLayout);
        const main = roots.main?.javaScript;
        assert.deepStrictEqual(main, {
            inputFilePath: '/source/index.js',
            targetFilePath: 'index.js',
            content: 'file content',
            isExecutable: true
        });
        assert.deepStrictEqual(
            { executable: isExecutable.firstCall.args, read: readFile.args },
            { executable: [ '/source/index.js' ], read: [ [ '/source/index.js' ] ] }
        );
        assert.strictEqual(main, result.contents[0]?.fileDescription);
        assert.strictEqual(roots.alias?.javaScript, main);
    });

    test('attributes dependencies to the scanned file when its source is also copied as an asset', async function () {
        const graph = createGraph({ rootFile: '/source/index.js', externalDependencyName: 'external' });
        const resolver = createResolver({ scan: fake.resolves(graph) });
        const result = await resolver.resolve({
            ...baseResolveOptions,
            additionalFiles: [ { inputFilePath: '/source/index.js', targetFilePath: 'copies/index.txt' } ]
        });

        assert.deepStrictEqual(result.externalDependencies.get('external'), {
            name: 'external',
            references: [ {
                targetFilePath: 'index.js',
                sourceSpecifier: 'external',
                emittedSpecifier: 'external'
            } ]
        });
    });
});
