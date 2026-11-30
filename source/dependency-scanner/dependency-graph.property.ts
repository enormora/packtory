import assert from 'node:assert';
import fastCheck from 'fast-check';
import { suite, test } from 'mocha';
import { prop, unique } from 'remeda';
import { Maybe } from 'true-myth';
import {
    createDependencyGraph,
    mergeDependencyFiles,
    type DependencyFiles,
    type LocalFile
} from './dependency-graph.ts';

const filePathArbitrary = fastCheck.stringMatching(/^[a-z][\da-z-]{0,7}\.js$/u);

function generatedEntryAt<T>(entries: readonly T[], index: number): T {
    const entry = entries[index];
    if (entry === undefined) {
        throw new Error(`Missing generated entry at index ${index}`);
    }
    return entry;
}

const dependencyFilesArbitrary: fastCheck.Arbitrary<DependencyFiles> = fastCheck
    .uniqueArray(filePathArbitrary, {
        minLength: 1,
        maxLength: 3
    })
    .chain(function (filePaths) {
        const fileIndexes = Array.from(filePaths.keys());
        const possibleConnections = fileIndexes.flatMap(function (fromIndex) {
            return fileIndexes.flatMap(function (toIndex) {
                if (fromIndex < toIndex) {
                    return [ [ fromIndex, toIndex ] as const ];
                }

                return [];
            });
        });

        return fastCheck
            .record({
                sourceMapFlags: fastCheck.array(fastCheck.boolean(), {
                    minLength: filePaths.length,
                    maxLength: filePaths.length
                }),
                externalDependencyNames: fastCheck.array(fastCheck.stringMatching(/^[a-z][\da-z-]{0,7}$/u), {
                    maxLength: 3
                }),
                connections: fastCheck.shuffledSubarray(possibleConnections)
            })
            .map(function (options) {
                const graph = createDependencyGraph(prop('filePath'));

                const dependencies = filePaths.map(function (filePath, index) {
                    const dependency = graph.addDependency(filePath, {
                        sourceMapFilePath: options.sourceMapFlags[index] === true
                            ? Maybe.just(`${filePath}.map`)
                            : Maybe.nothing()
                    });
                    options.externalDependencyNames.forEach(function (packageName, dependencyIndex) {
                        if (dependencyIndex % filePaths.length === index % filePaths.length) {
                            dependency.addExternalModuleReference({
                                kind: 'external-package',
                                packageName,
                                sourceSpecifier: packageName,
                                emittedSpecifier: packageName
                            });
                            }
                    });
                    return dependency;
                });

                options.connections.forEach(function ([ fromIndex, toIndex ]) {
                    const targetPath = generatedEntryAt(filePaths, toIndex);
                    generatedEntryAt(dependencies, fromIndex).addLocalModuleReference(
                        { kind: 'local-code', sourceSpecifier: targetPath, emittedSpecifier: targetPath },
                        generatedEntryAt(dependencies, toIndex)
                    );
                });

                return graph.flatten(generatedEntryAt(filePaths, 0));
            });
    });

const localFilesArbitrary: fastCheck.Arbitrary<readonly LocalFile[]> = fastCheck
    .uniqueArray(filePathArbitrary, {
        minLength: 1,
        maxLength: 3
    })
    .map(function (filePaths) {
        return filePaths.map(function (filePath) {
            const localFile: LocalFile = {
                filePath,
                targetFilePath: filePath,
                directDependencies: new Set<string>(),
                moduleReferences: []
            };
            return localFile;
        });
    });

suite('dependency-graph', function () {
    test('flatten() only references known file paths or generated source-map files', function () {
        fastCheck.assert(
            fastCheck.property(dependencyFilesArbitrary, function (dependencyFiles) {
                const filePaths = new Set(
                    dependencyFiles.localFiles.map(function (file) {
                        return file.filePath;
                    })
                );

                for (const file of dependencyFiles.localFiles) {
                    for (const dependency of file.directDependencies) {
                        assert.ok(filePaths.has(dependency) || dependency.endsWith('.js.map'));
                    }
                }

                for (const dependency of dependencyFiles.externalDependencies.values()) {
                    for (const { targetFilePath: reference } of dependency.references) {
                        assert.ok(filePaths.has(reference));
                    }
                }
            }),
            { numRuns: 5 }
        );
    });

    test('mergeDependencyFiles() preserves uniqueness by file path', function () {
        fastCheck.assert(
            fastCheck.property(localFilesArbitrary, localFilesArbitrary, function (firstLocalFiles, secondLocalFiles) {
                const first: DependencyFiles = {
                    localFiles: firstLocalFiles,
                    externalDependencies: new Map()
                };
                const second: DependencyFiles = {
                    localFiles: secondLocalFiles,
                    externalDependencies: new Map()
                };

                const merged = mergeDependencyFiles(first, [ second ]);
                const mergedPaths = merged.localFiles.map(function (file) {
                    return file.filePath;
                });

                assert.deepStrictEqual(mergedPaths, unique(mergedPaths));
            }),
            { numRuns: 5 }
        );
    });
});
