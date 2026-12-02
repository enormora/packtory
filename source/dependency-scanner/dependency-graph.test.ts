import assert from 'node:assert';
import { suite, test } from 'mocha';
import { prop } from 'remeda';
import { Maybe } from 'true-myth';
import { fake } from 'sinon';
import { externalDependencyAtPaths } from '../test-libraries/bundle-fixtures.ts';
import { createProject } from '../test-libraries/typescript-project.ts';
import type { ExternalModuleReference } from './artifact-module-reference.ts';
import {
    createDependencyGraph,
    type DependencyFiles,
    type DependencyGraph,
    mergeDependencyFiles
} from './dependency-graph.ts';

type ScannedDependency = ReturnType<DependencyGraph['addDependency']>;
type DependencyGraphNodeData = Parameters<DependencyGraph['addDependency']>[1];

const project = createProject();

function dependencyGraphNodeDataFactory(): DependencyGraphNodeData {
    return {
        sourceMapFilePath: Maybe.nothing(),
        project: {
            getProject: fake.returns(project)
        }
    };
}

function externalModuleReferences(packageNames: readonly string[]): readonly ExternalModuleReference[] {
    return packageNames.map(function (packageName) {
        return { kind: 'external-package', packageName, sourceSpecifier: packageName, emittedSpecifier: packageName };
    });
}

function dependencyWithExternalReferences(
    graph: Readonly<Pick<DependencyGraph, 'addDependency'>>,
    path: string,
    packageNames: readonly string[]
): ScannedDependency {
    const dependency = graph.addDependency(path, dependencyGraphNodeDataFactory());
    externalModuleReferences(packageNames).forEach(dependency.addExternalModuleReference);
    return dependency;
}

const barSpecifier = { kind: 'local-code', sourceSpecifier: './bar.js', emittedSpecifier: './bar.js' } as const;
const barReference = {
    type: 'local-code',
    sourceSpecifier: './bar.js',
    emittedSpecifier: './bar.js',
    targetFilePath: 'bar.js'
};
const fooBarLocalFiles = [
    {
        directDependencies: new Set([ 'bar.js' ]),
        filePath: 'foo.js',
        targetFilePath: 'foo.js',
        moduleReferences: [ barReference ],
        project
    },
    { directDependencies: new Set(), filePath: 'bar.js', targetFilePath: 'bar.js', moduleReferences: [], project }
];

suite('dependency-graph', function () {
    suite('nodes and connections', function () {
        test('dependencyAt() returns undefined for an unregistered file', function () {
            const graph = createDependencyGraph(prop('filePath'));
            assert.strictEqual(graph.dependencyAt('foo.js'), undefined);
        });

        test('dependencyAt() returns an endpoint for a registered file', function () {
            const graph = createDependencyGraph(prop('filePath'));

            graph.addDependency('foo.js', dependencyGraphNodeDataFactory());

            assert.notStrictEqual(graph.dependencyAt('foo.js'), undefined);
        });

        test('rejects two registrations for the same file', function () {
            const graph = createDependencyGraph(prop('filePath'));
            graph.addDependency('entry.js', dependencyGraphNodeDataFactory());

            assert.throws(function () {
                graph.addDependency('entry.js', dependencyGraphNodeDataFactory());
            }, { message: 'Node with id "entry.js" already exists' });
        });

        test('connecting a scanned dependency again keeps a single edge', function () {
            const graph = createDependencyGraph(prop('filePath'));

            const foo = graph.addDependency('foo.js', dependencyGraphNodeDataFactory());
            const bar = graph.addDependency('bar.js', dependencyGraphNodeDataFactory());
            foo.addLocalModuleReference(barSpecifier, bar);
            foo.addLocalModuleReference(barSpecifier, bar);

            const { entryFile, localFiles } = graph.flatten('foo.js');
            assert.deepStrictEqual(entryFile.directDependencies, new Set([ 'bar.js' ]));
            assert.deepStrictEqual(localFiles, [
                { ...fooBarLocalFiles[0], moduleReferences: [ barReference, barReference ] },
                fooBarLocalFiles[1]
            ]);
        });
    });

    suite('flattening', function () {
        test('rejects an unregistered entry in a manually assembled graph', function () {
            const graph = createDependencyGraph(prop('filePath'));
            assert.throws(function () {
                graph.flatten('missing.js');
            }, { message: 'Node with id "missing.js" does not exist' });
        });

        test('flatten() collects all nodes and returns a single list for all local files', function () {
            const graph = createDependencyGraph(prop('filePath'));

            const foo = graph.addDependency('foo.js', dependencyGraphNodeDataFactory());
            const bar = graph.addDependency('bar.js', dependencyGraphNodeDataFactory());
            foo.addLocalModuleReference(barSpecifier, bar);
            const result = graph.flatten('foo.js');

            assert.deepStrictEqual(result, {
                entryFile: fooBarLocalFiles[0],
                localFiles: fooBarLocalFiles,
                externalDependencies: new Map()
            });
        });

        test('flatten() collects all nodes and returns a single map for topLevelDependencies eliminating duplicates', function () {
            const graph = createDependencyGraph(prop('filePath'));

            const foo = dependencyWithExternalReferences(graph, 'foo.js', [ 'a', 'b' ]);
            const bar = dependencyWithExternalReferences(graph, 'bar.js', [ 'b', 'c' ]);
            foo.addLocalModuleReference(barSpecifier, bar);
            const result = graph.flatten('foo.js');

            const [ fooFile, barFile ] = fooBarLocalFiles;
            const entryFile = {
                ...fooFile,
                moduleReferences: [
                    { type: 'external-package', packageName: 'a', sourceSpecifier: 'a', emittedSpecifier: 'a' },
                    { type: 'external-package', packageName: 'b', sourceSpecifier: 'b', emittedSpecifier: 'b' },
                    barReference
                ]
            };
            assert.deepStrictEqual(result, {
                entryFile,
                localFiles: [ entryFile, {
                    ...barFile,
                    moduleReferences: [
                        { type: 'external-package', packageName: 'b', sourceSpecifier: 'b', emittedSpecifier: 'b' },
                        { type: 'external-package', packageName: 'c', sourceSpecifier: 'c', emittedSpecifier: 'c' }
                    ]
                } ],
                externalDependencies: new Map([
                    [ 'a', {
                        name: 'a',

                        references: [ { targetFilePath: 'foo.js', sourceSpecifier: 'a', emittedSpecifier: 'a' } ]
                    } ],
                    [ 'b', {
                        name: 'b',

                        references: [
                            { targetFilePath: 'foo.js', sourceSpecifier: 'b', emittedSpecifier: 'b' },
                            { targetFilePath: 'bar.js', sourceSpecifier: 'b', emittedSpecifier: 'b' }
                        ]
                    } ],
                    [ 'c', {
                        name: 'c',

                        references: [ { targetFilePath: 'bar.js', sourceSpecifier: 'c', emittedSpecifier: 'c' } ]
                    } ]
                ])
            });
        });

        test('flatten() keeps source map files projectless when the owning node has no project', function () {
            const graph = createDependencyGraph(prop('filePath'));

            graph.addDependency('foo.js', {
                sourceMapFilePath: Maybe.just('foo.js.map')
            });

            const { entryFile, localFiles } = graph.flatten('foo.js');

            assert.strictEqual(entryFile, localFiles[1]);
            assert.deepStrictEqual(localFiles, [
                {
                    directDependencies: new Set(),
                    filePath: 'foo.js.map',
                    targetFilePath: 'foo.js.map',
                    moduleReferences: [],
                    project: undefined
                },
                {
                    directDependencies: new Set([ 'foo.js.map' ]),
                    filePath: 'foo.js',
                    targetFilePath: 'foo.js',
                    moduleReferences: [],
                    project: undefined
                }
            ]);
        });
    });

    test('mergeDependencyFiles() merges two sets of dependency files', function () {
        const firstSet: DependencyFiles = {
            localFiles: [
                { filePath: 'foo.js', targetFilePath: 'foo.js', directDependencies: new Set(), moduleReferences: [] },
                { filePath: 'bar.js', targetFilePath: 'bar.js', directDependencies: new Set(), moduleReferences: [] }
            ],
            externalDependencies: new Map([
                [ 'a', externalDependencyAtPaths('a', [ 'foo.js' ]) ],
                [ 'b', externalDependencyAtPaths('b', [ 'foo.js' ]) ]
            ])
        };
        const secondSet: DependencyFiles = {
            localFiles: [
                { filePath: 'bar.js', targetFilePath: 'bar.js', directDependencies: new Set(), moduleReferences: [] },
                { filePath: 'baz.js', targetFilePath: 'baz.js', directDependencies: new Set(), moduleReferences: [] }
            ],
            externalDependencies: new Map([
                [ 'b', externalDependencyAtPaths('b', [ 'baz.js' ]) ],
                [ 'd', externalDependencyAtPaths('c', [ 'baz.js' ]) ]
            ])
        };
        const result = mergeDependencyFiles(firstSet, [ secondSet ]);

        assert.deepStrictEqual(result, {
            localFiles: [
                { filePath: 'foo.js', targetFilePath: 'foo.js', directDependencies: new Set(), moduleReferences: [] },
                { filePath: 'bar.js', targetFilePath: 'bar.js', directDependencies: new Set(), moduleReferences: [] },
                { filePath: 'baz.js', targetFilePath: 'baz.js', directDependencies: new Set(), moduleReferences: [] }
            ],
            externalDependencies: new Map([
                [ 'a', externalDependencyAtPaths('a', [ 'foo.js' ]) ],
                [ 'b', externalDependencyAtPaths('b', [ 'foo.js', 'baz.js' ]) ],
                [ 'c', externalDependencyAtPaths('c', [ 'baz.js' ]) ]
            ])
        });
    });
});
