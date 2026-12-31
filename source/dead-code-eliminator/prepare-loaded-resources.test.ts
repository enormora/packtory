import assert from 'node:assert';
import { suite, test } from 'mocha';
import { createDeadCodeEliminationTraceCollector } from '../test-libraries/dead-code-elimination-trace-fixtures.ts';
import { createProject } from '../test-libraries/typescript-project.ts';
import { bundleResource } from '../test-libraries/bundle-fixtures.ts';
import { bundleForCodeFile, inputs, inputWithoutTransformations } from '../test-libraries/eliminator-test-support.ts';
import { assertDefined } from '../test-libraries/deep-subset-assertion.ts';
import { createSourceEvaluation } from './evaluation/constant-evaluation.ts';
import { loadResources } from './load-resource.ts';
import { prepareLoadedResources } from './prepare-loaded-resources.ts';

suite('loaded resource preparation', function () {
    test('preserves the original computation when transformations are disabled', function () {
        const content = 'export function compute(){const local=6*7;return local;}';
        const bundle = bundleForCodeFile({
            name: 'package',
            inputFilePath: '/source/index.js',
            targetFilePath: 'index.js',
            content
        });
        const input = inputWithoutTransformations(bundle)[0];
        assertDefined(input);
        const loaded = loadResources(createProject, bundle.contents);
        const prepared = prepareLoadedResources(loaded, input, undefined);

        assert.strictEqual(prepared[0]?.sourceFile?.getFullText(), content);
    });

    test('replaces star exports with the names they provide', function () {
        const bundle = bundleForCodeFile({
            name: 'package',
            inputFilePath: '/source/index.js',
            targetFilePath: 'index.js',
            content: 'export * from "./dependency.js";',
            extraResources: [ {
                ...bundleResource('/source/dependency.js', { content: 'export const value=41;' }),
                isSubstituted: false
            } ]
        });
        const input = inputs(bundle)[0];
        assertDefined(input);
        const prepared = prepareLoadedResources(loadResources(createProject, bundle.contents), input, undefined);
        assert.strictEqual(prepared[0]?.sourceFile?.getFullText(), 'export {value} from "./dependency.js";');
    });

    test('does not report bindings that remain after preparation', function () {
        const bundle = bundleForCodeFile({
            name: 'package',
            inputFilePath: '/source/index.js',
            targetFilePath: 'index.js',
            content: 'function compute(){return 42;}export const result=compute();'
        });
        const input = inputs(bundle)[0];
        assertDefined(input);
        const { collector, events } = createDeadCodeEliminationTraceCollector();
        prepareLoadedResources(loadResources(createProject, bundle.contents), input, {
            collector,
            retention: undefined
        });
        assert.deepStrictEqual(events, []);
    });

    test('reports bindings that preparation removes', function () {
        const bundle = bundleForCodeFile({
            name: 'package',
            inputFilePath: '/source/index.js',
            targetFilePath: 'index.js',
            content: 'const unused=42;export const result=41;'
        });
        const input = inputs(bundle)[0];
        assertDefined(input);
        const { collector, events } = createDeadCodeEliminationTraceCollector();
        prepareLoadedResources(loadResources(createProject, bundle.contents), input, {
            collector,
            retention: undefined
        });
        assert.deepStrictEqual(events, [ {
            type: 'binding-removed',
            bundleName: 'package',
            inputFilePath: '/source/index.js',
            bindingIdentifier: 'index.js::unused'
        } ]);
    });

    test('uses linked module origins to reduce imported computations', function () {
        const bundle = bundleForCodeFile({
            name: 'package',
            inputFilePath: '/source/index.js',
            targetFilePath: 'index.js',
            content: 'import {value} from "./dependency.js";export const result=value+1;',
            extraResources: [ {
                ...bundleResource('/source/dependency.js', { content: 'export const value=41;' }),
                isSubstituted: false
            } ]
        });
        const input = inputs(bundle)[0];
        assertDefined(input);
        const loaded = loadResources(createProject, bundle.contents);
        const prepared = prepareLoadedResources(loaded, input, undefined);
        const source = prepared[0]?.sourceFile;
        assertDefined(source);
        const expression = source.getVariableDeclarationOrThrow('result').getInitializerOrThrow();
        assert.deepStrictEqual(createSourceEvaluation(source).primitiveValue(expression), { value: 42 });
    });
});
