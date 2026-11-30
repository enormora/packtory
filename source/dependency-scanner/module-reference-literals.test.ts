import assert from 'node:assert';
import { suite, test } from 'mocha';
import { createObservedProject, createProject } from '../test-libraries/typescript-project.ts';
import { getDirectModuleReferenceLiterals } from './module-reference-literals.ts';

suite('module reference literals', function () {
    for (const extension of [ 'ts', 'tsx' ]) {
        test(`reads ${extension} import syntax without reading its dependency`, async function () {
            const filePath = `/main.${extension}`;
            const observed = await createObservedProject([
                { filePath, content: 'import {value} from "./dependency"; export {value};' },
                { filePath: '/dependency.ts', content: 'export const value=42;' }
            ]);
            const source = observed.project.addSourceFileAtPath(filePath);
            observed.assertUnread('/dependency.ts');
            assert.deepStrictEqual(
                getDirectModuleReferenceLiterals(source).map(function (literal) {
                    return literal.getLiteralValue();
                }),
                [ './dependency' ]
            );
            observed.assertUnread('/dependency.ts');
        });
    }

    for (const filePath of [ 'index.ts', 'index.tsx', 'index.d.ts', 'index.d.mts', 'index.d.cts' ]) {
        test(`collects module specifiers from ${filePath}`, function () {
            const content = [
                'import(`./first`);',
                'import {value} from "./value";',
                'export * from "./exports";',
                'import legacy = require("./legacy");',
                'type Value = import("./types").Value<"not-a-module">;',
                'const load = () => import(`./dynamic`);',
                'const ignored = require("./not-a-typescript-import");'
            ]
                .join('\n');
            const source = createProject().createSourceFile(filePath, content);
            assert.deepStrictEqual(
                getDirectModuleReferenceLiterals(source).map(function (literal) {
                    return literal.getLiteralValue();
                }),
                [ './first', './value', './exports', './legacy', './types', './dynamic' ]
            );
        });
    }

    test('preserves JavaScript require calls and JSDoc imports', function () {
        const source = createProject().createSourceFile(
            'index.js',
            [
                '/** @type {import("./types").Value} */ const value=1;',
                'const dependency=require("./dependency");',
                'import(`./dynamic`);'
            ]
                .join('\n')
        );
        assert.deepStrictEqual(
            getDirectModuleReferenceLiterals(source).map(function (literal) {
                return literal.getLiteralValue();
            }),
            [ './types', './dependency', './dynamic' ]
        );
    });

    test('ignores import-like text outside module reference syntax', function () {
        const source = createProject().createSourceFile(
            'index.tsx',
            [
                'const expression = /import("fake")/;',
                'const element = <div title={"import(\\"fake\\")"}/>;',
                'type Invalid = import(`./invalid`).Value;',
                'type Label = "not-a-module";',
                'import("./real", "not-a-module");'
            ]
                .join('\n')
        );
        assert.deepStrictEqual(
            getDirectModuleReferenceLiterals(source).map(function (literal) {
                return literal.getLiteralValue();
            }),
            [ './real' ]
        );
    });
});
