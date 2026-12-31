import assert from 'node:assert';
import { suite, test } from 'mocha';
import { multiFileBindingsFor } from '../../../source/test-libraries/reachability-test-support.ts';
import { assertDefined } from '../../../source/test-libraries/deep-subset-assertion.ts';
import { createSourcePreparation } from '../../../source/source-transformation/source-preparation.ts';
import { createRuntimeModuleResolver } from '../../../source/dead-code-eliminator/runtime-module-resolution.ts';
import { prepareBundleSources } from '../../../source/dead-code-eliminator/transform/bundle-source-preparation.ts';

suite('bundle preparation convergence', function () {
    test('retains remaining computation when dependencies keep changing', function () {
        const [ file, dependency ] = multiFileBindingsFor([
            { filePath: '/repo/index.js', content: 'const unused=unknown.property;export{};' },
            { filePath: '/repo/dependency.js', content: 'export const value=0;' }
        ]);
        assertDefined(file);
        assertDefined(dependency);
        const preparation = createSourcePreparation(file.sourceFile.getSourceFile());
        let observations = 0;
        prepareBundleSources(
            [ preparation ],
            [ file, dependency ].map(function (module) {
                return { ...module, sourceFile: module.sourceFile.getSourceFile() };
            }),
            createRuntimeModuleResolver([]),
            function (expression) {
                assert.strictEqual(expression.getText(), 'unknown.property');
                observations += 1;
                assert.ok(observations <= 32);
                dependency.sourceFile.replaceWithText(`export const value=${observations};`);
                return true;
            }
        );
        assert.strictEqual(observations, 32);
        assert.strictEqual(preparation.sourceFile.getFullText(), 'const unused=unknown.property;export{};');
    });
});
