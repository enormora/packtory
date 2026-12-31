import assert from 'node:assert';
import { suite, test } from 'mocha';
import { createProject } from '../../test-libraries/typescript-project.ts';
import { resolveProjectModule } from '../../test-libraries/project-module-resolver.ts';
import { createSourceEvaluation } from './constant-evaluation.ts';
import { establishEvaluationEnvironment } from './evaluation-environment-establishment.ts';
import { evaluated, type EvaluatedValue } from './primitive-value.ts';

function evaluatedValue(content: string): EvaluatedValue | undefined {
    const source = createProject().createSourceFile('input.js', `${content}\nexport {};`);
    establishEvaluationEnvironment([ source ], resolveProjectModule);
    const expression = source.getVariableDeclarationOrThrow('value').getInitializerOrThrow();
    return createSourceEvaluation(source).primitiveValue(expression);
}

const constructors = [
    'Object',
    'Function',
    'Array',
    'Error',
    'TypeError',
    'RangeError',
    'SyntaxError',
    'ReferenceError',
    'Symbol',
    'Map',
    'Set',
    'WeakMap',
    'WeakSet',
    'Promise',
    'RegExp',
    'Number',
    'String',
    'Boolean'
];

const builtInTypes: readonly (readonly [string, string])[] = [
    ...constructors.flatMap(function (name) {
        return [
            [ name, 'function' ],
            [ `${name}.prototype`, name === 'Function' ? 'function' : 'object' ]
        ] as const;
    }),
    ...[ 'Math', 'JSON', 'Reflect' ].map(function (name) {
        return [ name, 'object' ] as const;
    }),
    ...[
        'Object.assign',
        'Object.create',
        'Object.defineProperty',
        'Object.entries',
        'Object.freeze',
        'Object.fromEntries',
        'Object.getOwnPropertyDescriptor',
        'Object.getOwnPropertyNames',
        'Object.getPrototypeOf',
        'Object.hasOwn',
        'Object.keys',
        'Object.setPrototypeOf',
        'Object.values',
        'Object.prototype.hasOwnProperty',
        'Object.prototype.isPrototypeOf',
        'Object.prototype.propertyIsEnumerable',
        'Object.prototype.toString',
        'Object.prototype.valueOf',
        'Function.prototype.apply',
        'Function.prototype.bind',
        'Function.prototype.call',
        'Array.from',
        'Array.isArray',
        'Array.of',
        'Symbol.for',
        'Symbol.keyFor'
    ]
        .map(function (path) {
            return [ path, 'function' ] as const;
        }),
    ...[ 'asyncIterator', 'hasInstance', 'iterator', 'toPrimitive', 'toStringTag' ].map(function (name) {
        return [ `Symbol.${name}`, 'symbol' ] as const;
    })
];

suite('built-in values', function () {
    for (const [ path, type ] of builtInTypes) {
        test(`knows the type of ${path}`, function () {
            assert.deepStrictEqual(evaluatedValue(`const value = typeof ${path};`), evaluated(type));
        });
    }

    for (
        const [ content, expected ] of [
            [ 'const value = typeof Error;', 'function' ],
            [ 'const value = typeof Error.prototype;', 'object' ],
            [ 'const value = typeof Function.prototype;', 'function' ],
            [ 'const value = typeof Math;', 'object' ],
            [ 'const value = typeof Symbol.iterator;', 'symbol' ],
            [ 'const value = typeof Object.keys;', 'function' ],
            [ 'const value = typeof Error.call;', 'function' ],
            [ 'const value = Error === Error;', true ],
            [ 'const value = Object.keys === Object.keys;', true ],
            [ 'const value = Error === null;', false ],
            [ 'const value = "keys" in Object;', true ],
            [ 'const value = ("captureStackTrace" in Error) ? 1 : 1;', 1 ],
            [ 'const value = "a" in { a: 1 };', true ],
            [ 'const value = "b" in { a: 1 };', false ],
            [ 'const value = "toString" in {};', true ],
            [ 'const value = 1 in [ 1, 2 ];', true ],
            [ 'const value = "a" in new Set();', false ],
            [ 'const value = "add" in new WeakSet();', true ],
            [ 'const value = "a" in { __proto__: { a: 1 } };', true ],
            [ 'const value = Symbol.for("a") === Symbol.for("a");', true ],
            [ 'const value = Symbol.for("a") === Symbol.for("b");', false ],
            [ 'const value = Symbol.for() === Symbol.for("undefined");', true ],
            [ 'const Error = 1;\nconst value = typeof Error;', 'number' ]
        ] as const
    ) {
        test(`evaluates ${content}`, function () {
            assert.deepStrictEqual(evaluatedValue(content), evaluated(expected));
        });
    }

    for (
        const content of [
            'const value = typeof Error.captureStackTrace;',
            'const value = Math.unknownMember;',
            'const value = typeof Math.has;',
            'const value = Object.prototype.unknownMember;',
            'Object.keys = null;\nconst value = typeof Object.keys;',
            'const value = Error === TypeError;',
            'const value = "captureStackTrace" in Error;',
            'const value = "a" in null;',
            'const value = ({}) in {};',
            'const value = "a" in { __proto__: compute() };',
            'const value = typeof Symbol.for({});',
            'const value = typeof Error.prototype.call;',
            'const value = typeof Math.call;',
            'const value = "a" in new Set([ 1 ]);',
            'const value = "clear" in new Set();',
            'const value = "entries" in new Set();',
            'const value = "forEach" in new Set();',
            'const value = "keys" in new Set();',
            'const value = "size" in new Set();',
            'const value = "values" in new Set();',
            'const value = "clear" in new Map();',
            'const value = "entries" in new Map();',
            'const value = "forEach" in new Map();',
            'const value = "keys" in new Map();',
            'const value = "size" in new Map();',
            'const value = "values" in new Map();',
            'const value = typeof ("captureStackTrace" in Error);',
            'const value = Math.unknownMember += 1;',
            'const read = (() => { const state = {}; return () => "a" in state; })();\nconst value = read();'
        ]
    ) {
        test(`leaves ${content} unknown`, function () {
            assert.strictEqual(evaluatedValue(content), undefined);
        });
    }
});
