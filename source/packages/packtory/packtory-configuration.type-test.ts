import { describe, expect, test } from 'tstyche';
import type { PackageConfiguration } from '../../test-libraries/public-package-api-expectations.ts';

describe('PacktoryConfiguration package entries', function () {
    test('PackageConfiguration accepts an entry with module specifiers and executable names', function () {
        expect<PackageConfiguration>().type.toBeAssignableFrom<{
            readonly name: 'parser';
            readonly publicEntries: {
                readonly parser: {
                    readonly source: { readonly javaScript: 'parse.js'; readonly declarationFile: 'types.d.mts'; };
                    readonly specifiers: readonly ['.', './parse'];
                    readonly binNames: readonly ['parse'];
                };
            };
            readonly privateEntries: { readonly worker: { readonly javaScript: 'worker.js'; }; };
        }>();
    });

    test('PackageConfiguration rejects public entries mixed with roots', function () {
        expect<PackageConfiguration>().type.not.toBeAssignableFrom<{
            readonly name: 'parser';
            readonly roots: Readonly<Record<string, never>>;
            readonly publicEntries: Readonly<Record<string, never>>;
        }>();
    });

    test('PackageConfiguration rejects an executable without JavaScript', function () {
        expect<PackageConfiguration>().type.not.toBeAssignableFrom<{
            readonly name: 'parser';
            readonly publicEntries: {
                readonly parser: {
                    readonly source: { readonly json: 'schema.json'; };
                    readonly specifiers: readonly ['./schema'];
                    readonly binNames: readonly ['parse'];
                };
            };
        }>();
    });
});
