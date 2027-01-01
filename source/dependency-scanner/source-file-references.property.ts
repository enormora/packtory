import assert from 'node:assert';
import { builtinModules } from 'node:module';
import { assert as assertProperty, constantFrom, property as defineProperty, stringMatching } from 'fast-check';
import { suite, test } from 'mocha';
import { createProject } from '../test-libraries/typescript-project.ts';
import { getReferencedModules } from './source-file-references.ts';

const packageManifestPath = '/package.json';

const builtinImportArbitrary = constantFrom(
    ...builtinModules.filter(function (moduleName) {
        return !moduleName.startsWith('_');
    })
);
const unresolvedImportArbitrary = stringMatching(/^[a-z][\da-z-]{0,10}$/u).filter(function (moduleName) {
    return !builtinModules.includes(moduleName) && !builtinModules.includes(`node:${moduleName}`);
});

suite('source-file-references', function () {
    test('getReferencedModules() does not throw for builtin imports', async function () {
        await assertProperty(
            defineProperty(builtinImportArbitrary, function (moduleName) {
                const project = createProject({
                    withFiles: [ { filePath: 'main.ts', content: `import value from "${moduleName}";` } ]
                });

                const references = getReferencedModules(project.getSourceFileOrThrow('main.ts'), packageManifestPath);

                assert.deepStrictEqual(references, []);
            })
        );
    });

    test('getReferencedModules() throws for unresolved non-builtin imports', async function () {
        await assertProperty(
            defineProperty(unresolvedImportArbitrary, function (moduleName) {
                const project = createProject({
                    withFiles: [ { filePath: 'main.ts', content: `import value from "${moduleName}";` } ]
                });

                assert.throws(function () {
                    getReferencedModules(project.getSourceFileOrThrow('main.ts'), packageManifestPath);
                }, Error);
            })
        );
    });
});
