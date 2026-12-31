import assert from 'node:assert';
import { TraceMap, originalPositionFor } from '@jridgewell/trace-mapping';
import { suite, test } from 'mocha';
import type { LinkedBundle } from '../../../source/linker/linked-bundle.ts';
import { buildLineIndex, offsetToLineColumn } from '../../../source/source-transformation/line-index.ts';
import { bundleForCodeFile, inputs } from '../../../source/test-libraries/eliminator-test-support.ts';
import { bundleResource } from '../../../source/test-libraries/bundle-fixtures.ts';
import { assertDefined } from '../../../source/test-libraries/deep-subset-assertion.ts';
import { createTestEliminator } from '../../../source/test-libraries/eliminator-fixtures.ts';
import { readSourceMapFixture } from '../../../source/test-libraries/source-map-fixtures.ts';

async function repeatedEffectBundle(): Promise<LinkedBundle> {
    const content =
        'if (false) {\n console.log("same");\n}\nconst unused = console.log("same");\nexport const value = 42;\n//# sourceMappingURL=index.js.map';
    const resource = bundleResource('/source/index.js.map', {
        targetFilePath: 'index.js.map',
        content: await readSourceMapFixture('repeated-effect')
    });
    return bundleForCodeFile({
        name: 'package',
        inputFilePath: '/source/index.js',
        targetFilePath: 'index.js',
        content,
        extraResources: [ {
            ...resource,
            isSubstituted: false
        } ]
    });
}

suite('eliminator prepared source maps', function () {
    test('maps repeated retained effects to their original occurrence', async function () {
        const [ output ] = await createTestEliminator().eliminate(inputs(await repeatedEffectBundle()));
        assertDefined(output);
        const emitted = output.contents.find(function (resource) {
            return resource.fileDescription.targetFilePath === 'index.js';
        });
        const emittedMap = output.contents.find(function (resource) {
            return resource.fileDescription.targetFilePath === 'index.js.map';
        });
        assertDefined(emitted);
        assertDefined(emittedMap);
        const generated = offsetToLineColumn(
            buildLineIndex(emitted.fileDescription.content),
            emitted.fileDescription.content.indexOf('console')
        );
        assert.deepStrictEqual(originalPositionFor(new TraceMap(emittedMap.fileDescription.content), generated), {
            source: 'original.ts',
            line: 4,
            column: 15,
            name: null
        });
    });
});
