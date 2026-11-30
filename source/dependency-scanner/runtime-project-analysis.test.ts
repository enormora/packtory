import assert from 'node:assert';
import { suite, test } from 'mocha';
import { fake } from 'sinon';
import { InMemoryFileSystemHost, Project } from 'ts-morph';
import { getReferencedModules } from './source-file-references.ts';
import { createTypescriptProjectAnalyzer, type TypescriptProject } from './typescript-project-analyzer.ts';

async function analyzeSources(
    files: Readonly<Record<string, string>>,
    resolveDeclarationFiles: boolean
): Promise<TypescriptProject> {
    const fileSystemHost = new InMemoryFileSystemHost();
    for (const [ filePath, content ] of Object.entries(files)) {
        await fileSystemHost.writeFile(filePath, content);
    }
    const analyzer = createTypescriptProjectAnalyzer({
        createProject(options) {
            return new Project(options);
        },
        getReferencedModules,
        fileSystemAdapters: {
            fileSystemHostWithoutFilter: fileSystemHost,
            fileSystemHostFilteringDeclarationFiles: fileSystemHost,
            withVirtualPackageManifest: fake.returns(fileSystemHost)
        }
    });
    return analyzer.analyzeProject('/source', { resolveDeclarationFiles, mainPackageManifest: { type: 'module' } });
}

suite('runtime project analysis', function () {
    test('loads the requested entry files together without adding unrelated sources', async function () {
        const project = await analyzeSources({
            '/source/first.js': 'export const first = 1;',
            '/source/second.js': 'export const second = 2;',
            '/source/unreachable.js': 'import "missing-package";'
        }, false);
        project.includeEntryFiles([ '/source/first.js', '/source/second.js' ]);
        assert.deepStrictEqual(
            project.getProject().getSourceFiles().map(function (source) {
                return source.getFilePath();
            }),
            [ '/source/first.js', '/source/second.js' ]
        );
        assert.deepStrictEqual(project.getReferencedModules('/source/first.js'), []);
        assert.deepStrictEqual(project.getReferencedModules('/source/second.js'), []);
    });

    test('loads requested sources without retaining unrelated syntax trees', async function () {
        const project = await analyzeSources({
            '/source/entry.js': 'export const live = 42;',
            '/source/unreachable.js': 'import "missing-package";'
        }, false);
        assert.deepStrictEqual(project.getProject().getSourceFiles(), []);
        assert.deepStrictEqual(project.getReferencedModules('/source/entry.js'), []);
        assert.deepStrictEqual(
            project.getProject().getSourceFiles().map(function (source) {
                return source.getFilePath();
            }),
            [ '/source/entry.js' ]
        );
        assert.deepStrictEqual(project.getReferencedModules('/source/missing.js'), []);
    });

    for (const extension of [ 'js', 'mjs', 'cjs' ]) {
        test(`records external dependencies in standalone .${extension} roots`, async function () {
            const filePath = `/source/entry.${extension}`;
            const project = await analyzeSources({
                [filePath]: extension === 'cjs'
                    ? 'const dependency = require("tslib"); exports.assign = dependency.__assign;'
                    : 'import { __assign } from "tslib"; export { __assign };',
                '/source/package.json': '{"type":"module"}',
                '/node_modules/tslib/package.json': '{"name":"tslib","main":"index.js"}',
                '/node_modules/tslib/index.js': 'exports.__assign = Object.assign;'
            }, false);

            assert.deepStrictEqual(project.getReferencedModules(filePath), [
                {
                    kind: 'external-package',
                    packageName: 'tslib',
                    sourceSpecifier: 'tslib',
                    emittedSpecifier: 'tslib'
                }
            ]);
        });

        test(`rejects unresolved imports in standalone .${extension} roots`, async function () {
            const filePath = `/source/entry.${extension}`;
            const project = await analyzeSources({
                [filePath]: extension === 'cjs' ? 'require("missing-package");' : 'import "missing-package";'
            }, false);

            assert.throws(function () {
                project.getReferencedModules(filePath);
            }, { message: `Failed to resolve import "missing-package" in file "${filePath}"` });
        });
    }

    test('resolves local references between runtime extensions', async function () {
        const project = await analyzeSources({
            '/source/package.json': '{"type":"module"}',
            '/source/entry.mjs': 'import bridge from "./bridge.cjs"; export { bridge };',
            '/source/bridge.cjs': 'module.exports = require("./value.js");',
            '/source/value.js': 'export const value = 1;'
        }, false);

        assert.deepStrictEqual(project.getReferencedModules('/source/entry.mjs'), [
            {
                kind: 'local-code',
                filePath: '/source/bridge.cjs',
                sourceSpecifier: './bridge.cjs',
                emittedSpecifier: './bridge.cjs'
            }
        ]);
        assert.deepStrictEqual(project.getReferencedModules('/source/bridge.cjs'), [
            {
                kind: 'local-code',
                filePath: '/source/value.js',
                sourceSpecifier: './value.js',
                emittedSpecifier: './value.js'
            }
        ]);
    });

    test('keeps declaration discovery separate from runtime discovery', async function () {
        const project = await analyzeSources({
            '/source/entry.mjs': 'import "missing-package";',
            '/source/entry.cjs': 'require("missing-package");',
            '/source/entry.js': 'import "missing-package";',
            '/source/entry.d.ts': 'export declare const value: string;'
        }, true);

        assert.deepStrictEqual(project.getProject().getSourceFiles(), []);
        assert.deepStrictEqual(project.getReferencedModules('/source/entry.d.ts'), []);
        assert.deepStrictEqual(
            project.getProject().getSourceFiles().map(function (sourceFile) {
                return sourceFile.getFilePath();
            }),
            [ '/source/entry.d.ts' ]
        );
        assert.deepStrictEqual(project.getReferencedModules('/source/entry.mjs'), []);
        assert.deepStrictEqual(project.getReferencedModules('/source/entry.cjs'), []);
    });
});
