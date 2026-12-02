import assert from 'node:assert';
import { suite, test } from 'mocha';
import { findMatchingImportEntry } from './imports-key-matcher.ts';

suite('imports-key-matcher', function () {
    suite('import key patterns', function () {
        for (
            const [ specifier, key, matches ] of [
                [ '#literal.+[value]', '#literal.+[value]', true ],
                [ '#literal-value', '#literal.+[value]', false ],
                [ '#foo#foo', '#foo', false ],
                [ '#foo/nested/file.js', '#foo/*.js', true ],
                [ '#foo/file.ts', '#foo/*.js', false ],
                [ '#other/file.js', '#foo/*.js', false ],
                [ '#foo/.js', '#foo/*.js', true ],
                [ '#foo/', '#foo/*', true ],
                [ '#suffix', '#*suffix', true ],
                [ '#ab', '#ab*ab', false ],
                [ '#foo/a+b.x', '#foo/*+b.x', true ],
                [ '#foo/aabXx', '#foo/*+b.x', false ],
                [ '#foo/a/b.js', '#foo/*/*.js', false ],
                [ '#🦊/file.js', '#🦊/*.js', true ]
            ] as const
        ) {
            test(`matches ${specifier} against ${key}: ${String(matches)}`, function () {
                const expected = matches ? key : undefined;
                assert.strictEqual(findMatchingImportEntry(specifier, { [key]: './target.js' })?.[0], expected);
            });
        }
    });

    suite('entry lookup', function () {
        test('findMatchingImportEntry returns undefined when the imports field is empty', function () {
            assert.deepStrictEqual(findMatchingImportEntry('#foo', {}), undefined);
        });

        test('findMatchingImportEntry returns undefined when no entry matches the specifier', function () {
            assert.deepStrictEqual(findMatchingImportEntry('#foo', { '#bar': './bar.js' }), undefined);
        });

        test('findMatchingImportEntry returns the exact key when one matches the specifier verbatim', function () {
            assert.deepStrictEqual(findMatchingImportEntry('#foo', { '#foo': './foo.js' }), [ '#foo', './foo.js' ]);
        });

        test('findMatchingImportEntry returns the wildcard key when the specifier matches its pattern', function () {
            assert.deepStrictEqual(
                findMatchingImportEntry('#foo/bar', { '#foo/*': './foo/*.js' }),
                [ '#foo/*', './foo/*.js' ]
            );
        });
    });

    suite('precedence', function () {
        test('findMatchingImportEntry prefers the longer wildcard key when several patterns match', function () {
            assert.deepStrictEqual(
                findMatchingImportEntry('#foo/bar/baz', { '#foo/*': './foo/*.js', '#foo/bar/*': './foo/bar/*.js' }),
                [ '#foo/bar/*', './foo/bar/*.js' ]
            );
        });

        test('findMatchingImportEntry keeps the first matching wildcard when lengths tie', function () {
            assert.deepStrictEqual(
                findMatchingImportEntry('#a/b', { '#a*/b': './first.js', '#a/b*': './second.js' }),
                [ '#a*/b', './first.js' ]
            );
        });

        test('findMatchingImportEntry prefers an exact key over wildcard keys that also match', function () {
            assert.deepStrictEqual(
                findMatchingImportEntry('#foo', { '#*': './*.js', '#foo': './foo.js' }),
                [ '#foo', './foo.js' ]
            );
        });

        test('findMatchingImportEntry prefers an exact key over wildcards regardless of insertion order', function () {
            assert.deepStrictEqual(
                findMatchingImportEntry('#foo', { '#foo': './foo.js', '#*': './*.js' }),
                [ '#foo', './foo.js' ]
            );
        });

        test('findMatchingImportEntry prefers an exact key over a longer wildcard that also matches', function () {
            assert.deepStrictEqual(
                findMatchingImportEntry('#a', { '#a*': './long.js', '#a': './exact.js' }),
                [ '#a', './exact.js' ]
            );
        });

        test('findMatchingImportEntry prefers an exact key listed before a longer wildcard that also matches', function () {
            assert.deepStrictEqual(
                findMatchingImportEntry('#a', { '#a': './exact.js', '#a*': './long.js' }),
                [ '#a', './exact.js' ]
            );
        });

        test('findMatchingImportEntry prefers the longer wildcard when neither matches the specifier exactly and the longer one is listed first', function () {
            assert.deepStrictEqual(
                findMatchingImportEntry('#foo/bar/baz', { '#foo/bar/*': './long.js', '#foo/*': './short.js' }),
                [ '#foo/bar/*', './long.js' ]
            );
        });
    });
});
