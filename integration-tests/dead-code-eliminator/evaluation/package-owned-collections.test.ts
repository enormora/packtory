import assert from 'node:assert';
import { suite, test } from 'mocha';
import { evaluated } from '../../../source/dead-code-eliminator/evaluation/primitive-value.ts';
import { valueWithPackage } from '../../../source/test-libraries/package-evaluation-fixtures.ts';

suite('package-owned collections', function () {
    for (
        const [ name, content, expected ] of [
            [
                'reads entries added during module initialization',
                'const seen = new Set(); seen.add("a"); export const has = (key) => seen.has(key);',
                evaluated(true)
            ],
            [
                'accepts restored entries',
                'const seen = new Set(); export function has(key) { seen.add(key); seen.delete(key); return 1; }',
                evaluated(1)
            ],
            [
                'rejects an added set entry',
                'const seen = new Set(); export function has(key) { seen.add(key); return 1; }',
                undefined
            ],
            [
                'rejects an added map entry',
                'const cache = new Map(); export function has(key) { cache.set(key, 1); return 1; }',
                undefined
            ]
        ] as const
    ) {
        test(`${name} at load time`, function () {
            assert.deepStrictEqual(
                valueWithPackage('all', 'import { has } from "color-lib";\nconst value = has("a");', {
                    'index.js': content
                }),
                expected
            );
        });
    }
});
