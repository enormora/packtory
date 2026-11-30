import assert from 'node:assert';
import { suite, test } from 'mocha';
import { createProject } from '../../test-libraries/typescript-project.ts';
import { resolveRuntimeModule } from '../runtime-module-resolution.ts';
import { schemaPackageFile, schemaPackageManifest } from '../pure-expression-test-support.ts';
import { importedResult, isRecordResult, opaqueResult, typeOfResult, type AbstractValue } from './abstract-value.ts';
import { createSourceEvaluation } from './constant-evaluation.ts';
import { establishEvaluationEnvironment } from './evaluation-environment-establishment.ts';

function canDiscardValue(content: string): boolean {
    const source = createProject().createSourceFile('input.js', `${content}\nexport {};`);
    establishEvaluationEnvironment(
        [ source ],
        resolveRuntimeModule
    );
    const expression = source.getVariableDeclarationOrThrow('value').getInitializerOrThrow();
    return createSourceEvaluation(source).canDiscard(expression);
}

const summarizedPackage = [
    'export function make() { return {}; }',
    'export function count() { return 1; }',
    'export const tools = { make() { return {}; } };',
    'export const created = compute();'
]
    .join('\n');

function summarizedValue(content: string): AbstractValue | undefined {
    const project = createProject({
        withFiles: [
            { filePath: '/project/source/index.ts', content },
            schemaPackageManifest(),
            schemaPackageFile(summarizedPackage)
        ]
    });
    const source = project.getSourceFileOrThrow('/project/source/index.ts');
    establishEvaluationEnvironment(project.getSourceFiles(), resolveRuntimeModule);
    const expression = source.getVariableDeclarationOrThrow('value').getInitializerOrThrow();
    return createSourceEvaluation(source).knownValue(expression);
}

function namespacePackageValue(content: string): AbstractValue | undefined {
    const project = createProject({
        withFiles: [
            { filePath: '/project/source/index.ts', content },
            schemaPackageManifest(),
            schemaPackageFile(
                [
                    'import * as z from "./schemas.js";',
                    'export { z };',
                    'export * from "./schemas.js";',
                    'export const tools = { make() { return {}; } };'
                ]
                    .join('\n')
            ),
            {
                filePath: '/project/node_modules/schema-lib/schemas.js',
                content: [
                    'export function make() { return {}; }',
                    'export function parse(input) { record(input); }',
                    'export const nested = { make() { return {}; } };'
                ]
                    .join('\n')
            }
        ]
    });
    const source = project.getSourceFileOrThrow('/project/source/index.ts');
    establishEvaluationEnvironment(project.getSourceFiles(), resolveRuntimeModule);
    const expression = source.getVariableDeclarationOrThrow('value').getInitializerOrThrow();
    return createSourceEvaluation(source).knownValue(expression);
}

suite('imported values', function () {
    for (
        const [ content, expected ] of [
            [
                'import { make } from "schema-lib";\nconst value = make;',
                importedResult('callable', { from: 'schema-lib', path: [ 'make' ] })
            ],
            [
                'import { tools } from "schema-lib";\nconst value = tools;',
                importedResult('object', { from: 'schema-lib', path: [ 'tools' ] })
            ],
            [ 'import { created } from "schema-lib";\nconst value = created;', opaqueResult('value') ],
            [ 'import { tools } from "schema-lib";\ntools.extra = 1;\nconst value = tools;', opaqueResult('value') ],
            [ 'import { count } from "schema-lib";\nconst value = count();', opaqueResult('value') ],
            [
                'import { make } from "schema-lib";\nconst value = make();',
                importedResult('object', { from: 'schema-lib', path: [ 'make', { type: 'call-result' } ] })
            ]
        ] as const
    ) {
        test(`reads a summarized import as described by its summary: ${content}`, function () {
            assert.deepStrictEqual(summarizedValue(content), expected);
        });
    }

    for (
        const content of [
            'import { other } from "other-lib";\nconst value = other.member;',
            'import { other } from "other-lib";\nconst value = other();',
            'const value = missing.member;',
            'import { make } from "lib";\nfunction probe() { return make; }\nconst value = probe();'
        ]
    ) {
        test(`keeps an unproven import observable: ${content}`, function () {
            assert.strictEqual(canDiscardValue(content), false);
        });
    }

    suite('module namespace members', function () {
        for (
            const [ content, path ] of [
                [
                    [
                        'import { z } from "schema-lib";',
                        'export function check(input) { return z.parse(input); }',
                        'const value = z.make();'
                    ],
                    [ 'z', 'make' ]
                ],
                [
                    [
                        'import * as lib from "schema-lib";',
                        'export function check(input) { return lib.parse(input); }',
                        'const value = lib.make();'
                    ],
                    [ 'make' ]
                ]
            ] as const
        ) {
            test(`trusts a namespace member despite an unproven sibling call: ${content.join(' ')}`, function () {
                assert.deepStrictEqual(
                    namespacePackageValue(content.join('\n')),
                    importedResult('object', { from: 'schema-lib', path: [ ...path, { type: 'call-result' } ] })
                );
            });
        }

        for (
            const content of [
                [
                    'import { z } from "schema-lib";',
                    'export function mutate() { z.nested.extra = 1; }',
                    'const value = z.nested.make();'
                ]
            ]
        ) {
            test(`requires a shape proof below a namespace member or on an object: ${content.join(' ')}`, function () {
                assert.strictEqual(namespacePackageValue(content.join('\n')), undefined);
            });
        }

        test('trusts package state when the bundle only calls members of an imported object', function () {
            const value = namespacePackageValue([
                'import { tools } from "schema-lib";',
                'export function check(input) { return tools.parse(input); }',
                'const value = tools.make();'
            ]
                .join('\n'));
            assert.strictEqual(value !== undefined && isRecordResult(value), true);
        });
    });

    test('reports an imported callable as a function', function () {
        assert.strictEqual(typeOfResult(importedResult('callable', { from: 'lib', path: [ 'make' ] })), 'function');
    });
});
