import assert from 'node:assert';
import { suite, test } from 'mocha';
import { analyzedBundleResource } from '../../test-libraries/bundle-fixtures.ts';
import { inspectWorkspaceImports } from '../inspectors/workspace-imports.ts';
import { compareWorkspaceImports } from './workspace-import-comparison.ts';

suite('workspace import comparison', function () {
    test('explains sibling rewrites and removed imports with deterministic unique references', function () {
        const first = {
            packageName: 'sibling',
            sourcePath: 'index.js',
            sourceSpecifier: '../sibling.js',
            emittedSpecifier: 'sibling/subpath'
        };
        const removed = {
            packageName: 'external',
            sourcePath: 'old.js',
            sourceSpecifier: 'external',
            emittedSpecifier: 'external'
        };
        assert.deepStrictEqual(
            compareWorkspaceImports(
                [ first, { ...first, sourcePath: 'another.js' }, first, removed ],
                [ first, {
                    ...first,
                    sourcePath: 'another.js'
                } ]
            ),
            [
                {
                    label: 'external imports',
                    before: 'old.js: external',
                    after: 'no retained import',
                    status: 'changed'
                },
                {
                    label: 'sibling imports',
                    before: 'another.js: ../sibling.js, index.js: ../sibling.js',
                    after: 'another.js: sibling/subpath, index.js: sibling/subpath',
                    status: 'changed'
                }
            ]
        );
    });

    test('records package and sibling references and excludes local references', function () {
        const contents = [ analyzedBundleResource('/source/index.js', {
            isSubstituted: true,
            moduleReferences: [
                { type: 'external-package', sourceSpecifier: 'pkg', emittedSpecifier: 'pkg', packageName: 'pkg' },
                {
                    type: 'linked-code',
                    sourceSpecifier: '../sibling.js',
                    emittedSpecifier: 'sibling',
                    packageName: 'sibling',
                    targetFilePath: 'index.js'
                },
                {
                    type: 'local-code',
                    sourceSpecifier: './local.js',
                    emittedSpecifier: './local.js',
                    targetFilePath: 'local.js'
                }
            ]
        }) ];
        assert.deepStrictEqual(inspectWorkspaceImports({ contents }), [
            { packageName: 'pkg', sourcePath: 'index.js', sourceSpecifier: 'pkg', emittedSpecifier: 'pkg' },
            {
                packageName: 'sibling',
                sourcePath: 'index.js',
                sourceSpecifier: '../sibling.js',
                emittedSpecifier: 'sibling'
            }
        ]);
    });
});
