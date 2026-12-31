import assert from 'node:assert';
import { suite, test } from 'mocha';
import type { ArtifactModuleReference } from '../dependency-scanner/artifact-module-reference.ts';
import { fileBindingsFor } from '../test-libraries/reachability-test-support.ts';
import { bindArtifactModuleReferences } from './artifact-module-reference-contract.ts';
import type { FileBindings } from './reachability/binding-identifier.ts';

const sharedReference: ArtifactModuleReference = {
    type: 'local-code',
    sourceSpecifier: './shared.ts',
    emittedSpecifier: './shared.js',
    targetFilePath: 'shared.js'
};

function fileWithReferences(
    targetFilePath: string,
    content: string,
    moduleReferences: readonly ArtifactModuleReference[]
): FileBindings {
    return { ...fileBindingsFor(targetFilePath, content), moduleReferences };
}

suite('artifact module reference contract', function () {
    test('names every emitted module literal without an artifact reference', function () {
        const files = [
            fileWithReferences(
                'index.js',
                'export { shared } from "./shared.js"; export const load = () => import("./lazy.js");',
                []
            ),
            fileWithReferences('data.js', 'export const data = import.meta.resolve("./data.json");', [])
        ];
        assert.throws(function () {
            bindArtifactModuleReferences({ bundleName: 'package', files });
        }, {
            message: [
                'Dead code elimination artifact reference contract failed:',
                'package: index.js is missing artifact module reference for "./shared.js"',
                'package: index.js is missing artifact module reference for "./lazy.js"',
                'package: data.js is missing artifact module reference for "./data.json"'
            ]
                .join('\n')
        });
    });

    test('rejects a module literal when the artifact references only name other specifiers', function () {
        const files = [ fileWithReferences('index.js', 'export * from "./other.js";', [ sharedReference ]) ];
        assert.throws(function () {
            bindArtifactModuleReferences({ bundleName: 'package', files });
        }, /package: index\.js is missing artifact module reference for "\.\/other\.js"/u);
    });

    test('does not require artifact references for node builtins', function () {
        const files = [ fileWithReferences('index.js', 'import "node:fs"; import "path";', []) ];
        const boundFiles = bindArtifactModuleReferences({ bundleName: 'package', files });
        assert.strictEqual(boundFiles.length, 1);
    });

    test('indexes the artifact references of a file by emitted specifier', function () {
        const files = [ fileWithReferences('index.js', 'export * from "./shared.js";', [ sharedReference ]) ];
        const [ file ] = bindArtifactModuleReferences({ bundleName: 'package', files });
        assert.strictEqual(file?.referencesBySpecifier.get('./shared.js'), sharedReference);
    });
});
