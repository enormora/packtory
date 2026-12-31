import assert from 'node:assert';
import { suite, test } from 'mocha';
import {
    createPackageBundle,
    valueWithPackage,
    type PackageFiles
} from '../../test-libraries/package-evaluation-fixtures.ts';
import { objectOfResult } from './abstract-value.ts';
import { packageExportNames } from './package-export-name.ts';

function spreadKeys(files: PackageFiles): readonly string[] | undefined {
    const value = valueWithPackage(
        'all',
        'import * as library from "color-lib";\nfunction run() { return { ...library }; }\nconst value = run();',
        files
    );
    return objectOfResult(value ?? { value: undefined })?.ownEntries()?.map(function ([ key ]) {
        return key;
    });
}

function exportNamesOf(files: PackageFiles): readonly string[] | undefined {
    const bundle = createPackageBundle({
        analyzed: 'all',
        bundle: { 'index.js': 'import "color-lib";\nexport {};' },
        dependency: files,
        entry: 'index.js'
    });
    return packageExportNames(bundle.getProject().getSourceFileOrThrow('/project/node_modules/color-lib/index.js'));
}

function starChain(length: number): PackageFiles {
    const links = Array.from({ length }, function (_unused, index) {
        const name = index === 0 ? 'index.js' : `link-${String(index)}.js`;
        const content = index + 1 < length
            ? `export * from "./link-${String(index + 1)}.js";`
            : 'export const end = 1;';
        return [ name, content ] as const;
    });
    return Object.fromEntries(links);
}

const listed: readonly (readonly [string, PackageFiles, readonly string[]])[] = [
    [
        'declared exports in code unit order',
        {
            'index.js': [
                'import "./a.js";',
                'export const zeta = 1;',
                'export function alpha() {}',
                'export const Beta = 2;',
                'function hidden() {}',
                'const internal = 3;',
                'export {};'
            ]
                .join('\n'),
            'a.js': 'export const fromA = 1;'
        },
        [ 'Beta', 'alpha', 'zeta' ]
    ],
    [ 'local export lists', { 'index.js': 'const value = 1;\nexport { value as exported, value };' }, [
        'exported',
        'value'
    ] ],
    [
        'star re-exports without their default export',
        {
            'index.js': 'export * from "./a.js";\nexport const local = 1;',
            'a.js': 'export const fromA = 2;\nexport default 3;'
        },
        [ 'fromA', 'local' ]
    ],
    [
        'star re-exports of modules with a default declaration',
        { 'index.js': 'export * from "./a.js";', 'a.js': 'export default function () {}\nexport const fromA = 2;' },
        [ 'fromA' ]
    ],
    [
        'namespace and named re-exports',
        {
            'index.js': 'export * as nested from "./a.js";\nexport { fromA as renamed } from "./a.js";',
            'a.js': 'export const fromA = 2;'
        },
        [ 'nested', 'renamed' ]
    ],
    [
        'explicit exports that shadow star re-exports',
        { 'index.js': 'export * from "./a.js";\nexport const fromA = 9;', 'a.js': 'export const fromA = 2;' },
        [ 'fromA' ]
    ],
    [ 'star re-export chains of up to 64 further modules', starChain(65), [ 'end' ] ]
];

const unknown: readonly (readonly [string, PackageFiles])[] = [
    [ 'ambiguous star re-exports', {
        'index.js': 'export * from "./a.js";\nexport * from "./b.js";',
        'a.js': 'export const shared = 1;',
        'b.js': 'export const shared = 2;'
    } ],
    [ 'star re-exports of unresolvable modules', { 'index.js': 'export * from "./missing.js";' } ],
    [ 'destructured exports', { 'index.js': 'const source = { value: 1 };\nexport const { value } = source;' } ],
    [ 'destructured exports next to plain ones', {
        'index.js': 'const source = { value: 1 };\nexport const { value } = source, other = 2;'
    } ],
    [ 'star re-export chains deeper than 64 further modules', starChain(66) ]
];

const unreadable: readonly (readonly [string, PackageFiles, readonly string[]])[] = [
    [ 'exports of unresolvable modules', { 'index.js': 'export { missing as value } from "./missing.js";' }, [
        'value'
    ] ],
    [ 'default declarations', { 'index.js': 'export default function () {}\nexport const named = 1;' }, [
        'default',
        'named'
    ] ],
    [ 'default expressions', { 'index.js': 'export const named = 1;\nexport default named;' }, [ 'default', 'named' ] ]
];

suite('package namespaces', function () {
    for (const [ name, files, keys ] of listed) {
        test(`lists and spreads ${name}`, function () {
            assert.deepStrictEqual([ exportNamesOf(files), spreadKeys(files) ], [ keys, keys ]);
        });
    }

    for (const [ name, files ] of unknown) {
        test(`neither lists nor spreads ${name}`, function () {
            assert.deepStrictEqual([ exportNamesOf(files), spreadKeys(files) ], [ undefined, undefined ]);
        });
    }

    for (const [ name, files, names ] of unreadable) {
        test(`lists but does not spread ${name}`, function () {
            assert.deepStrictEqual([ exportNamesOf(files), spreadKeys(files) ], [ names, undefined ]);
        });
    }

    test('lists star re-exports that form a cycle once', function () {
        const files = {
            'index.js': 'export * from "./a.js";\nexport const first = 1;',
            'a.js': 'export * from "./index.js";\nexport const second = 2;'
        };

        assert.deepStrictEqual(exportNamesOf(files), [ 'first', 'second' ]);
    });

    test('spreads the values of the exports', function () {
        const value = valueWithPackage(
            'all',
            'import * as library from "color-lib";\nfunction run() { return { ...library }.answer; }\nconst value = run();',
            { 'index.js': 'export const answer = 42;' }
        );

        assert.deepStrictEqual(value, { value: 42 });
    });
});
