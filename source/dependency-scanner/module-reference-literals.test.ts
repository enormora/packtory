import assert from 'node:assert';
import { suite, test } from 'mocha';
import { createProject } from '../test-libraries/typescript-project.ts';
import { getModuleReferenceLiterals } from './module-reference-literals.ts';

suite('module reference literals', function () {
    test('does not treat a directive as a module reference', function () {
        const source = createProject().createSourceFile('input.js', '"use strict";import "./dependency.js";');
        assert.deepStrictEqual(
            getModuleReferenceLiterals(source).map(function (literal) {
                return literal.getLiteralValue();
            }),
            [ './dependency.js' ]
        );
    });
});
