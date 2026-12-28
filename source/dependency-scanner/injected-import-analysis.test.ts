import assert from 'node:assert';
import { suite, test } from 'mocha';
import { SyntaxKind, type SourceFile, type StringLiteral } from 'ts-morph';
import { assertDefined } from '../test-libraries/deep-subset-assertion.ts';
import { createObservedProject, createProject } from '../test-libraries/typescript-project.ts';
import { getInjectedDynamicImportLiterals } from './injected-dynamic-imports.ts';

function collectInjectedImports(source: SourceFile): readonly StringLiteral[] {
    const calls = new Map(
        source.getDescendantsOfKind(SyntaxKind.CallExpression).map(function (call) {
            return [ call.compilerNode, call ] as const;
        })
    );
    return getInjectedDynamicImportLiterals(Array.from(calls.keys()), function (call) {
        const expression = calls.get(call);
        assertDefined(expression);
        return expression;
    });
}

suite('injected import analysis work', function () {
    test('finds each literal passed through the same injected loader', function () {
        const project = createProject();
        const source = project.createSourceFile(
            '/project/loader.js',
            [
                'export function invoke(load){load("./first.js");return load("./second.js");}',
                'invoke(path=>import(path));'
            ]
                .join('\n')
        );
        assert.deepStrictEqual(
            collectInjectedImports(source).map(function (literal) {
                return literal.getLiteralText();
            }),
            [ './first.js', './second.js' ]
        );
    });

    test('updates injected imports when a caller in another file changes', function () {
        const project = createProject();
        const source = project.createSourceFile(
            '/project/loader.js',
            'export function invoke(load){return load("./module.js");}'
        );
        const caller = project.createSourceFile(
            '/project/main.js',
            'import {invoke} from "./loader.js";invoke(value=>value);'
        );
        assert.deepStrictEqual(collectInjectedImports(source), []);
        caller.replaceWithText('import {invoke} from "./loader.js";invoke(path=>import(path));');
        assert.deepStrictEqual(
            collectInjectedImports(source).map(function (literal) {
                return literal.getLiteralText();
            }),
            [ './module.js' ]
        );
        caller.replaceWithText('import {invoke} from "./loader.js";invoke(value=>value);');
        assert.deepStrictEqual(collectInjectedImports(source), []);
    });

    test('finds injected imports in anonymous default functions', function () {
        const project = createProject();
        const source = project.createSourceFile(
            '/project/loader.js',
            'export default function(load){return load("./module.js");}'
        );
        project.createSourceFile('/project/main.js', 'import invoke from "./loader.js";invoke(path=>import(path));');
        assert.deepStrictEqual(
            collectInjectedImports(source).map(function (literal) {
                return literal.getLiteralText();
            }),
            [ './module.js' ]
        );
    });

    test('finds an injected loader among several function parameters', function () {
        const source = createProject().createSourceFile(
            'input.js',
            [
                'function invoke(context,load){return load("./module.js");}',
                'invoke(null,path=>import(path));'
            ]
                .join('\n')
        );

        assert.deepStrictEqual(
            collectInjectedImports(source).map(function (literal) {
                return literal.getLiteralText();
            }),
            [ './module.js' ]
        );
    });

    test('finds a literal imported by an injected loader after a dynamic argument', function () {
        const source = createProject().createSourceFile(
            'input.js',
            [
                'function invoke(load,context){return load(context,"./module.js");}',
                'invoke((context,path)=>import(path),{});'
            ]
                .join('\n')
        );

        assert.deepStrictEqual(
            collectInjectedImports(source).map(function (literal) {
                return literal.getLiteralText();
            }),
            [ './module.js' ]
        );
    });

    test('ignores a nested callback parameter that shadows the injected loader', function () {
        const source = createProject().createSourceFile(
            'input.js',
            [
                'function invoke(load){const call=(load)=>load("./not-imported.js");call(value=>value);}',
                'invoke(value=>import(value));'
            ]
                .join('\n')
        );

        assert.deepStrictEqual(collectInjectedImports(source), []);
    });

    for (
        const content of [
            'import {read} from "./dependency.js";export function invoke(load,value){load(value);}',
            'import {read} from "./dependency.js";export function invoke(value){read("literal");}',
            'import * as reader from "./dependency.js";export function invoke(value){reader.read("literal");}',
            'import {read} from "./dependency.js";export function invoke(reader,value){reader.read(value);}',
            'import {read} from "./dependency.js";export function unrelated(read){}read("literal");',
            'import * as reader from "./dependency.js";export function unrelated(reader){}reader.read("literal");',
            'import {read} from "./dependency.js";export function invoke({load}){load("literal");}'
        ]
    ) {
        test(`does not load semantic dependencies for an ineligible call in ${content}`, async function () {
            const dependencyPath = '/project/dependency.js';
            const { project, assertUnread } = await createObservedProject([
                { filePath: dependencyPath, content: 'export function read(value){return value;}' }
            ]);
            const source = project.createSourceFile('/project/index.js', content);

            assert.deepStrictEqual(collectInjectedImports(source), []);
            assertUnread(dependencyPath);
        });
    }
});
