import assert from 'node:assert';
import { suite, test } from 'mocha';
import type { SourceFile } from 'ts-morph';
import { assertDefined } from '../test-libraries/deep-subset-assertion.ts';
import type { ArtifactModuleReference } from '../dependency-scanner/artifact-module-reference.ts';
import { createProject } from '../test-libraries/typescript-project.ts';
import { createRuntimeModuleResolver } from './runtime-module-resolution.ts';
import type { RuntimeModuleResolver } from './evaluation/package-resolution.ts';
import { packageProjectOf } from './package-project.ts';

function preparedSourceFile(): SourceFile {
    const project = createProject({
        withFiles: [
            { filePath: '/.packtory-artifacts/index.js', content: 'import { make } from "rewritten";' },
            {
                filePath: '/repo/node_modules/original/package.json',
                content: '{"type":"module","exports":"./index.js"}'
            },
            { filePath: '/repo/node_modules/original/index.js', content: 'export { make } from "./builder.js";' },
            { filePath: '/repo/node_modules/original/builder.js', content: 'export function make() { return {}; }' }
        ]
    });
    return project.getSourceFileOrThrow('/.packtory-artifacts/index.js');
}

async function bundleSourceImportingInstalledPackage(): Promise<SourceFile> {
    const project = createProject({
        withFiles: [ { filePath: '/repo/index.js', content: 'import { make } from "installed";' } ]
    });
    const fileSystem = project.getFileSystem();
    await fileSystem.writeFile('/repo/node_modules/installed/package.json', '{"type":"module","exports":"./index.js"}');
    await fileSystem.writeFile('/repo/node_modules/installed/index.js', 'export function make() { return {}; }');
    return project.getSourceFileOrThrow('/repo/index.js');
}

function resolverFor(
    sourceFile: SourceFile,
    moduleReferences: readonly ArtifactModuleReference[]
): RuntimeModuleResolver {
    return createRuntimeModuleResolver(
        [ {
            sourceFile,
            inputFilePath: '/repo/build/index.js',
            moduleReferences
        } ]
    );
}

const resolveInstalledModule = createRuntimeModuleResolver([]);

suite('runtime dependency resolution for prepared files', function () {
    test('uses the recorded original specifier and importing file location', function () {
        const sourceFile = preparedSourceFile();
        const resolveModule = resolverFor(sourceFile, [ {
            type: 'external-package',
            sourceSpecifier: 'original',
            emittedSpecifier: 'rewritten',
            packageName: 'original'
        } ]);

        assert.strictEqual(
            resolveModule('rewritten', sourceFile)?.getFilePath(),
            '/repo/node_modules/original/index.js'
        );
        assert.strictEqual(resolveModule('original', sourceFile), undefined);
    });

    test('resolves re-exports from the dependency location', function () {
        const sourceFile = preparedSourceFile();
        const resolveModule = resolverFor(sourceFile, [ {
            type: 'external-package',
            sourceSpecifier: 'original',
            emittedSpecifier: 'rewritten',
            packageName: 'original'
        } ]);
        const dependency = resolveModule('rewritten', sourceFile);
        assertDefined(dependency);

        assert.strictEqual(
            resolveModule('./builder.js', dependency)?.getFilePath(),
            '/repo/node_modules/original/builder.js'
        );
    });

    test('keeps missing references unresolved even when the original package is installed', function () {
        const sourceFile = preparedSourceFile();

        assert.strictEqual(resolverFor(sourceFile, [])('original', sourceFile), undefined);
    });

    test('keeps local references on the prepared package graph', function () {
        const sourceFile = preparedSourceFile();
        const resolveModule = resolverFor(sourceFile, [ {
            type: 'local-code',
            sourceSpecifier: 'original',
            emittedSpecifier: 'rewritten',
            targetFilePath: 'other.js'
        } ]);

        assert.strictEqual(resolveModule('rewritten', sourceFile), undefined);
    });

    test('loads installed package files into the package project', async function () {
        const sourceFile = await bundleSourceImportingInstalledPackage();
        const bundleProject = sourceFile.getProject();

        const dependency = resolveInstalledModule('installed', sourceFile);

        assertDefined(dependency);
        assert.strictEqual(dependency.getProject(), packageProjectOf(bundleProject));
        assert.strictEqual(bundleProject.getSourceFile('/repo/node_modules/installed/index.js'), undefined);
        assert.strictEqual(resolveInstalledModule('installed', sourceFile), dependency);
    });

    test('reuses package files the bundle project already contains', async function () {
        const sourceFile = await bundleSourceImportingInstalledPackage();
        const contained = sourceFile.getProject().addSourceFileAtPath('/repo/node_modules/installed/index.js');

        assert.strictEqual(resolveInstalledModule('installed', sourceFile), contained);
    });

    test('loads modules that an installed package re-exports', async function () {
        const sourceFile = await bundleSourceImportingInstalledPackage();
        await sourceFile.getProject().getFileSystem().writeFile(
            '/repo/node_modules/installed/builder.js',
            'export function build() { return {}; }'
        );
        const dependency = resolveInstalledModule('installed', sourceFile);
        assertDefined(dependency);

        assert.strictEqual(
            resolveInstalledModule('./builder.js', dependency)?.getFilePath(),
            '/repo/node_modules/installed/builder.js'
        );
    });

    for (
        const [ description, manifest, fileName, isRuntimeModule ] of [
            [ 'js files in packages without a module type', '{"exports":"./index.js"}', 'index.js', false ],
            [ 'mjs files in packages without a module type', '{"exports":"./index.mjs"}', 'index.mjs', true ],
            [ 'ts files in module packages', '{"type":"module","exports":"./index.ts"}', 'index.ts', false ],
            [ 'declaration files', '{"exports":"./index.d.ts"}', 'index.d.ts', false ],
            [ 'commonjs files', '{"exports":"./index.cjs"}', 'index.cjs', false ],
            [ 'files that only the module field names', '{"module":"./module.mjs"}', 'module.mjs', false ]
        ] as const
    ) {
        test(`${isRuntimeModule ? 'resolves' : 'does not resolve'} ${description}`, function () {
            const filePath = `/repo/node_modules/installed/${fileName}`;
            const project = createProject({
                withFiles: [
                    { filePath: '/repo/index.js', content: 'import { make } from "installed";' },
                    { filePath: '/repo/node_modules/installed/package.json', content: manifest },
                    { filePath, content: 'export const make = 1;' }
                ]
            });

            assert.strictEqual(
                resolveInstalledModule('installed', project.getSourceFileOrThrow('/repo/index.js')),
                isRuntimeModule ? project.getSourceFileOrThrow(filePath) : undefined
            );
        });
    }
});
