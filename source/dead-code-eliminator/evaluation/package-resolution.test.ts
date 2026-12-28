import assert from 'node:assert';
import { suite, test } from 'mocha';
import type { SourceFile } from 'ts-morph';
import { createProject } from '../../test-libraries/typescript-project.ts';
import { resolveModuleOnce } from './package-resolution.ts';

suite('package module resolution', function () {
    test('resolves each specifier once per importing module', function () {
        const project = createProject();
        const importer = project.createSourceFile('/project/index.js', 'export {};');
        const target = project.createSourceFile('/project/target.js', 'export {};');
        const requests: string[] = [];
        function resolve(specifier: string): SourceFile | undefined {
            requests.push(specifier);
            return specifier === './target.js' ? target : undefined;
        }

        assert.strictEqual(resolveModuleOnce(resolve, './target.js', importer), target);
        assert.strictEqual(resolveModuleOnce(resolve, './target.js', importer), target);
        assert.strictEqual(resolveModuleOnce(resolve, './missing.js', importer), undefined);
        assert.strictEqual(resolveModuleOnce(resolve, './missing.js', importer), undefined);
        assert.deepStrictEqual(requests, [ './target.js', './missing.js' ]);
    });
});
