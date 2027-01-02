import assert from 'node:assert';
import { suite, test } from 'mocha';
import { Maybe } from 'true-myth';
import { createDependencyGraph, type DependencyGraph } from '../dependency-scanner/dependency-graph.ts';
import type { DependencyScanner } from '../dependency-scanner/scanner.ts';
import { withPromiseDeadline } from '../test-libraries/promise-with-deadline.ts';
import { createBundleFileLocations } from './content.ts';
import { resolveDependenciesForAllRoots, type RootScanRequest } from './dependency-resolution-walker.ts';

async function withinDeadline<Resolution>(resolution: Promise<Resolution>): Promise<Resolution> {
    return withPromiseDeadline(resolution, 'root resolution', 1000);
}

type ScanCall = {
    readonly entries: readonly string[];
    readonly resolveDeclarationFiles: boolean;
};

type TrackingScanner = {
    readonly scanner: DependencyScanner;
    readonly calls: readonly ScanCall[];
};

function addGraphFile(graph: DependencyGraph, filePath: string): ReturnType<DependencyGraph['addDependency']> {
    return graph.addDependency(filePath, {
        sourceMapFilePath: Maybe.nothing()
    });
}

function graphWithFiles(rootFile: string, additionalLocalFiles: readonly string[]): DependencyGraph {
    const graph = createDependencyGraph(createBundleFileLocations('/source').targetFor);
    const root = addGraphFile(graph, rootFile);
    for (const file of additionalLocalFiles) {
        root.addLocalModuleReference(
            { kind: 'local-code', sourceSpecifier: file, emittedSpecifier: file },
            addGraphFile(graph, file)
        );
    }
    return graph;
}

function trackingScanner(): TrackingScanner {
    const calls: ScanCall[] = [];
    const scanner: DependencyScanner = {
        async scan(entry, _sourcesFolder, options) {
            calls.push({ entries: [ entry ], resolveDeclarationFiles: options.resolveDeclarationFiles ?? false });
            return graphWithFiles(entry, []);
        },
        async scanEntries(entries, _sourcesFolder, options) {
            calls.push({ entries, resolveDeclarationFiles: options.resolveDeclarationFiles ?? false });
            const graph = createDependencyGraph(createBundleFileLocations('/source').targetFor);
            for (const entry of entries) {
                addGraphFile(graph, entry);
            }
            return graph;
        }
    };
    return {
        calls,
        scanner
    };
}

function scannerWithGraphs(graphEntries: readonly (readonly [string, DependencyGraph])[]): TrackingScanner {
    const graphs = new Map(graphEntries);
    const calls: ScanCall[] = [];
    const scanner: DependencyScanner = {
        async scan(entry, _sourcesFolder, options) {
            calls.push({ entries: [ entry ], resolveDeclarationFiles: options.resolveDeclarationFiles ?? false });
            return graphs.get(entry) ?? graphWithFiles(entry, []);
        },
        async scanEntries(entryFiles, _sourcesFolder, options) {
            calls.push({ entries: entryFiles, resolveDeclarationFiles: options.resolveDeclarationFiles ?? false });
            return {
                flatten(entry) {
                    return (graphs.get(entry) ?? graphWithFiles(entry, [])).flatten(entry);
                }
            };
        }
    };
    return {
        calls,
        scanner
    };
}

const stubMainPackageManifest = { type: 'module' } as const;

function optionsForRoots(roots: RootScanRequest['roots']): RootScanRequest {
    return {
        mainPackageManifest: stubMainPackageManifest,
        includeSourceMapFiles: false,
        roots
    };
}

type ScannedRootFile = ReturnType<DependencyGraph['flatten']>['entryFile'];

function scannedRootFile(file: ScannedRootFile): ScannedRootFile {
    return file;
}

suite('dependency-resolution-walker', function () {
    test('retains JSON roots without scanning them as code', async function () {
        const { scanner, calls } = trackingScanner();
        const { loadRoots, ...result } = await withinDeadline(resolveDependenciesForAllRoots(
            scanner,
            optionsForRoots({ config: { json: '/source/config.json' } }),
            [],
            createBundleFileLocations('/source')
        ));
        const json = {
            filePath: '/source/config.json',
            targetFilePath: 'config.json',
            directDependencies: new Set(),
            moduleReferences: []
        };
        const roots = await loadRoots(scannedRootFile);
        assert.deepStrictEqual(
            { ...result, roots },
            { externalDependencies: new Map(), localFiles: [ json ], roots: { config: { json } } }
        );
        assert.strictEqual(roots.config?.json, result.localFiles[0]);
        assert.deepStrictEqual(calls, []);
    });

    test('scans declaration-only roots and their transitive dependencies', async function () {
        const { scanner, calls } = scannerWithGraphs([ [
            '/source/index.d.ts',
            graphWithFiles('/source/index.d.ts', [ '/source/settings.d.ts' ])
        ] ]);
        const result = await withinDeadline(resolveDependenciesForAllRoots(
            scanner,
            optionsForRoots({ types: { declarationFile: '/source/index.d.ts' } }),
            [],
            createBundleFileLocations('/source')
        ));
        assert.deepStrictEqual(calls, [ { entries: [ '/source/index.d.ts' ], resolveDeclarationFiles: true } ]);
        const roots = await result.loadRoots(scannedRootFile);
        assert.strictEqual(roots.types?.declarationFile, result.localFiles[0]);
        assert.deepStrictEqual(
            result.localFiles.map(function (file) {
                return file.filePath;
            }),
            [ '/source/index.d.ts', '/source/settings.d.ts' ]
        );
    });

    test('resolveDependenciesForAllRoots scans every root js entry once', async function () {
        const { scanner, calls } = trackingScanner();
        await withinDeadline(resolveDependenciesForAllRoots(
            scanner,
            optionsForRoots({
                main: { javaScript: '/source/index.js' },
                other: { javaScript: '/source/other.js' }
            }),
            [],
            createBundleFileLocations('/source')
        ));

        assert.deepStrictEqual(
            calls
                .flatMap(function (call) {
                    return call.entries;
                })
                .toSorted(function (left, right) {
                    return left.localeCompare(right);
                }),
            [ '/source/index.js', '/source/other.js' ]
        );
    });

    test('resolveDependenciesForAllRoots also scans the declaration entry with resolveDeclarationFiles=true when present', async function () {
        const { scanner, calls } = trackingScanner();
        await withinDeadline(resolveDependenciesForAllRoots(
            scanner,
            optionsForRoots({ main: { javaScript: '/source/index.js', declarationFile: '/source/index.d.ts' } }),
            [],
            createBundleFileLocations('/source')
        ));

        assert.deepStrictEqual(calls, [
            { entries: [ '/source/index.js' ], resolveDeclarationFiles: false },
            { entries: [ '/source/index.d.ts' ], resolveDeclarationFiles: true }
        ]);
    });

    test('resolveDependenciesForAllRoots skips declaration companions for js dependencies in typed packages', async function () {
        const { scanner, calls } = scannerWithGraphs([
            [ '/source/index.js', graphWithFiles('/source/index.js', [ '/source/internal.js' ]) ],
            [ '/source/internal.d.ts', graphWithFiles('/source/internal.d.ts', []) ]
        ]);

        const result = await withinDeadline(resolveDependenciesForAllRoots(
            scanner,
            optionsForRoots({ main: { javaScript: '/source/index.js', declarationFile: '/source/index.d.ts' } }),
            [],
            createBundleFileLocations('/source')
        ));
        const indexFile = result.localFiles.find(function (localFile) {
            return localFile.filePath === '/source/index.js';
        });

        assert.deepStrictEqual(calls, [
            { entries: [ '/source/index.js' ], resolveDeclarationFiles: false },
            { entries: [ '/source/index.d.ts' ], resolveDeclarationFiles: true }
        ]);
        assert.deepStrictEqual(indexFile?.directDependencies, new Set([ 'internal.js' ]));
        const internalDeclarationFile = result.localFiles.find(function (localFile) {
            return localFile.filePath === '/source/internal.d.ts';
        });
        assert.strictEqual(internalDeclarationFile, undefined);
    });

    test('resolveDependenciesForAllRoots scans a shared declaration root once', async function () {
        const { scanner, calls } = trackingScanner();
        await withinDeadline(resolveDependenciesForAllRoots(
            scanner,
            optionsForRoots({
                main: { javaScript: '/source/index.js', declarationFile: '/source/shared.d.ts' },
                other: { javaScript: '/source/other.js', declarationFile: '/source/shared.d.ts' }
            }),
            [],
            createBundleFileLocations('/source')
        ));

        assert.deepStrictEqual(calls, [
            { entries: [ '/source/index.js', '/source/other.js' ], resolveDeclarationFiles: false },
            { entries: [ '/source/shared.d.ts' ], resolveDeclarationFiles: true }
        ]);
    });

    test('resolveDependenciesForAllRoots does not scan root js declaration companions', async function () {
        const { scanner, calls } = scannerWithGraphs([
            [ '/source/index.js', graphWithFiles('/source/index.js', []) ]
        ]);

        await withinDeadline(resolveDependenciesForAllRoots(
            scanner,
            optionsForRoots({ main: { javaScript: '/source/index.js', declarationFile: '/source/types.d.ts' } }),
            [],
            createBundleFileLocations('/source')
        ));

        assert.deepStrictEqual(calls, [
            { entries: [ '/source/index.js' ], resolveDeclarationFiles: false },
            { entries: [ '/source/types.d.ts' ], resolveDeclarationFiles: true }
        ]);
    });

    test('resolveDependenciesForAllRoots skips declaration companions for js-only packages', async function () {
        const { scanner, calls } = scannerWithGraphs([
            [ '/source/index.js', graphWithFiles('/source/index.js', [ '/source/internal.js' ]) ]
        ]);

        await withinDeadline(resolveDependenciesForAllRoots(
            scanner,
            optionsForRoots({ main: { javaScript: '/source/index.js' } }),
            [],
            createBundleFileLocations('/source')
        ));

        assert.deepStrictEqual(calls, [ { entries: [ '/source/index.js' ], resolveDeclarationFiles: false } ]);
    });

    test('resolveDependenciesForAllRoots scans promoted declaration companions', async function () {
        const { scanner, calls } = scannerWithGraphs([
            [ '/source/other.js', graphWithFiles('/source/other.js', [ '/source/internal.js' ]) ],
            [ '/source/internal.d.ts', graphWithFiles('/source/internal.d.ts', []) ]
        ]);

        await withinDeadline(resolveDependenciesForAllRoots(
            scanner,
            optionsForRoots({
                main: { javaScript: '/source/index.js', declarationFile: '/source/index.d.ts' },
                other: { javaScript: '/source/other.js' }
            }),
            [ '/source/internal.d.ts' ],
            createBundleFileLocations('/source')
        ));

        assert.deepStrictEqual(calls, [
            { entries: [ '/source/index.js', '/source/other.js' ], resolveDeclarationFiles: false },
            { entries: [ '/source/index.d.ts', '/source/internal.d.ts' ], resolveDeclarationFiles: true }
        ]);
    });
});
