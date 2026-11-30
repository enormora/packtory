import assert from 'node:assert';
import { suite, test } from 'mocha';
import { fake } from 'sinon';
import { Maybe } from 'true-myth';
import { createDependencyGraph, type DependencyGraph } from '../dependency-scanner/dependency-graph.ts';
import { createFakeFileManager } from '../test-libraries/fake-file-manager.ts';
import { createBundleFileLocations } from './content.ts';
import type { ResolvedBundle } from './resolved-bundle.ts';
import { createResourceResolver, type ResourceResolver } from './resource-resolver.ts';

type ExpectedReference = {
    readonly sourceSpecifier: string;
    readonly emittedSpecifier: string;
};

function resolverForGraph(graph: DependencyGraph): ResourceResolver {
    return createResourceResolver({
        dependencyScanner: {
            scanEntries: fake.resolves(graph)
        },
        fileManager: createFakeFileManager()
    });
}

function expectedNestedIndexDependency(references: readonly ExpectedReference[]): unknown {
    return {
        name: 'dep',

        references: references.map(function (reference) {
            return {
                targetFilePath: 'nested/index.js',
                sourceSpecifier: reference.sourceSpecifier,
                emittedSpecifier: reference.emittedSpecifier
            };
        })
    };
}

async function resolvePackageA(resolver: ResourceResolver): Promise<ResolvedBundle> {
    return await resolver.resolve({
        name: 'package-a',
        sourcesFolder: '/source',
        roots: { main: { javaScript: '/source/nested/index.js' } },
        surface: { mode: 'implicit', defaultModuleRoot: 'main' },
        includeSourceMapFiles: false,
        additionalFiles: [],
        mainPackageManifest: { type: 'module' }
    });
}

suite('resource-resolver external dependencies', function () {
    test('resolve() rewrites bare external dependency references to target paths', async function () {
        const graph = createDependencyGraph(createBundleFileLocations('/source').targetFor);
        const entry = graph.addDependency('/source/nested/index.js', { sourceMapFilePath: Maybe.nothing() });
        entry.addExternalModuleReference({
            kind: 'external-package',
            packageName: 'dep',
            sourceSpecifier: 'dep',
            emittedSpecifier: 'dep'
        });
        const resolver = resolverForGraph(graph);

        const result = await resolvePackageA(resolver);

        assert.deepStrictEqual(
            result.externalDependencies.get('dep'),
            expectedNestedIndexDependency([ { sourceSpecifier: 'dep', emittedSpecifier: 'dep' } ])
        );
    });

    test('resolve() rewrites external dependency references to target paths', async function () {
        const graph = createDependencyGraph(createBundleFileLocations('/source').targetFor);
        const entry = graph.addDependency('/source/nested/index.js', { sourceMapFilePath: Maybe.nothing() });
        entry.addExternalModuleReference({
            kind: 'external-package',
            packageName: 'dep',
            sourceSpecifier: 'dep/source',
            emittedSpecifier: 'dep'
        });
        entry.addExternalModuleReference({
            kind: 'external-package',
            packageName: 'dep',
            sourceSpecifier: 'dep/other-source',
            emittedSpecifier: 'dep/other'
        });
        const resolver = resolverForGraph(graph);

        const result = await resolvePackageA(resolver);

        assert.deepStrictEqual(
            result.externalDependencies.get('dep'),
            expectedNestedIndexDependency([
                { sourceSpecifier: 'dep/source', emittedSpecifier: 'dep' },
                { sourceSpecifier: 'dep/other-source', emittedSpecifier: 'dep/other' }
            ])
        );
    });
});
