import assert from 'node:assert';
import { suite, test } from 'mocha';
import { createProject } from '../../test-libraries/typescript-project.ts';
import { resolveRuntimeModule } from '../runtime-module-resolution.ts';
import { assertDefined } from '../../test-libraries/deep-subset-assertion.ts';
import { eitherResult, typeOfResult, type AbstractValue } from './abstract-value.ts';
import { createSourceEvaluation } from './constant-evaluation.ts';
import { establishEvaluationEnvironment } from './evaluation-environment-establishment.ts';
import { evaluated } from './primitive-value.ts';

function knownValue(content: string): AbstractValue | undefined {
    const source = createProject().createSourceFile('input.js', `${content}\nexport {};`);
    establishEvaluationEnvironment([ source ], undefined, resolveRuntimeModule);
    const expression = source.getVariableDeclarationOrThrow('value').getInitializerOrThrow();
    return createSourceEvaluation(source).knownValue(expression);
}

suite('string method calls', function () {
    for (
        const [ expression, expected ] of [
            [ '"banana".indexOf("an")', 1 ],
            [ '"banana".indexOf("an", 2)', 3 ],
            [ '"banana".indexOf("x")', -1 ],
            [ '"banana".includes("nan")', true ],
            [ '"banana".includes("ban", 1)', false ],
            [ '"banana".startsWith("ban")', true ],
            [ '"banana".startsWith("an", 1)', true ],
            [ '"banana".endsWith("na")', true ],
            [ '"banana".endsWith("an", 3)', true ],
            [ '"banana".slice(1, 3)', 'an' ],
            [ '"banana".slice(3)', 'ana' ],
            [ '"banana".slice()', 'banana' ],
            [ '"banana".slice(undefined, 2)', 'ba' ],
            [ '"banana".length', 6 ]
        ] as const
    ) {
        test(`evaluates ${expression}`, function () {
            assert.deepStrictEqual(knownValue(`const value = ${expression};`), evaluated(expected));
        });
    }

    test('distributes a method call over alternative receivers', function () {
        assert.deepStrictEqual(
            knownValue('const text = /x/ ? "ab" : "ba";\nconst value = text.indexOf("a") + text.length;'),
            eitherResult(evaluated(2), evaluated(3))
        );
    });

    for (
        const content of [
            'const value = "banana".indexOf({ toString() { return "a"; } });',
            'const value = "banana".indexOf("a", "1");',
            'const value = "banana".slice("1");',
            'const value = "banana".slice(0, "1");',
            'const value = "banana".at(0);',
            'const value = "banana".size;',
            'const value = (5).length;',
            'const value = "banana".indexOf();',
            'const value = (1).toString();',
            'const value = compute().indexOf("a");',
            'String.prototype.indexOf = replacement;\nconst value = "banana".indexOf("a");'
        ]
    ) {
        test(`keeps an unsupported or patched string method unknown: ${content}`, function () {
            assert.strictEqual(knownValue(content), undefined);
        });
    }

    test('formats with a color function written like the yoctocolors package', function () {
        const content = [
            'const enabled = /x/;',
            'const format = (open, close) => {',
            '    if (!enabled) { return (input) => input; }',
            '    const openCode = "[" + open + "m";',
            '    const closeCode = "[" + close + "m";',
            '    return (input) => {',
            '        const string = input + "";',
            '        let index = string.indexOf(closeCode);',
            '        if (index === -1) { return openCode + string + closeCode; }',
            '        let result = openCode;',
            '        let lastIndex = 0;',
            '        while (index !== -1) {',
            '            result += string.slice(lastIndex, index) + openCode;',
            '            lastIndex = index + closeCode.length;',
            '            index = string.indexOf(closeCode, lastIndex);',
            '        }',
            '        return result + string.slice(lastIndex) + closeCode;',
            '    };',
            '};',
            'const bold = format(1, 22);',
            'const single = bold("x");',
            'const value = bold(bold("x"));'
        ]
            .join('\n');
        const source = createProject().createSourceFile('input.js', `${content}\nexport {};`);
        establishEvaluationEnvironment([ source ], undefined, resolveRuntimeModule);
        const evaluation = createSourceEvaluation(source);
        const single = evaluation.knownValue(source.getVariableDeclarationOrThrow('single').getInitializerOrThrow());
        const nested = evaluation.knownValue(source.getVariableDeclarationOrThrow('value').getInitializerOrThrow());

        assert.deepStrictEqual(single, eitherResult(evaluated('[1mx[22m'), evaluated('x')));
        assertDefined(nested);
        assert.strictEqual(typeOfResult(nested), 'string');
    });
});
