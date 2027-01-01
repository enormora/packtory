import assert from 'node:assert';
import { suite, test } from 'mocha';
import { createProject } from '../../test-libraries/typescript-project.ts';
import { createSourcePreparation } from '../../source-transformation/source-preparation.ts';
import { removeUnusedArguments } from './unused-arguments.ts';

suite('unused argument proofs', function () {
    const effect = 'function effect(unused){console.log("effect");}';
    for (
        const [ description, path, source, expected ] of [
            [
                'a nested call',
                'index.js',
                `${effect}export const value=consume(effect(42));`,
                `${effect}export const value=consume(effect());`
            ],
            [
                'a call inside a removed argument',
                'index.js',
                `${effect}function pure(unused){return 1;}export const value=effect(pure(42));`,
                `${effect}function pure(unused){return 1;}export const value=effect();`
            ],
            [
                'an unused argument after a used one',
                'index.js',
                'function effect(value,unused){console.log(value);}export const value=effect(first(),2);',
                'function effect(value,unused){console.log(value);}export const value=effect(first());'
            ],
            [
                'an argument beyond the declared parameters',
                'index.js',
                'function effect(){console.log("effect");}export const value=effect(42);',
                'function effect(){console.log("effect");}export const value=effect();'
            ],
            [
                'a used argument with a trailing comma',
                'index.js',
                'function effect(value){console.log(value);}export const value=effect(42,);',
                null
            ],
            [
                'an argument that replaces a default with an effect',
                'index.js',
                'function effect(unused=console.log(1)){console.log(2);}export const value=effect(42);',
                null
            ],
            [
                'a function that reads its argument list',
                'index.js',
                'function effect(unused){console.log(arguments.length);}export const value=effect(42);',
                null
            ],
            [
                'an unused argument with an effect',
                'index.js',
                `${effect}export const value=effect(compute());`,
                null
            ],
            [ 'a script call', 'index.cjs', `${effect}effect(42);`, null ],
            [
                'an inline function expression',
                'index.js',
                'export const value=(function(unused){console.log(1);})(42);',
                null
            ],
            [
                'an ambient declaration',
                'index.ts',
                'declare function effect(unused: number): void;export const value=effect(42);',
                null
            ],
            [
                'a rest parameter after an unused parameter',
                'index.js',
                'function effect(unused,...values){console.log(values.length);}export const value=effect(1,2,3);',
                null
            ],
            [
                'a spread followed by a fixed value',
                'index.js',
                `${effect}export const value=effect(...values,42);`,
                null
            ]
        ] as const
    ) {
        test(`rewrites only proven unused arguments for ${description}`, function () {
            const preparation = createSourcePreparation(createProject().createSourceFile(path, source));
            removeUnusedArguments({
                ...preparation,
                applyEdits(edits) {
                    assert.notDeepStrictEqual(edits, []);
                    preparation.applyEdits(edits);
                }
            }, function () {
                return false;
            });
            assert.strictEqual(preparation.sourceFile.getFullText(), expected ?? source);
        });
    }
});
