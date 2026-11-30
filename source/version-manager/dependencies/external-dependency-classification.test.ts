import assert from 'node:assert';
import { suite, test } from 'mocha';
import { externalDependencyAtPaths } from '../../test-libraries/bundle-fixtures.ts';
import type { ExternalDependency } from '../../dependency-scanner/external-dependencies.ts';
import type { MainPackageManifest } from '../../configuration/package-manifest.ts';
import { groupExternalDependencies } from './external-dependency-classification.ts';

function externalDependency(name: string): ExternalDependency {
    return externalDependencyAtPaths(name, [ '/source/a.ts' ]);
}

const baseMainPackageManifest: MainPackageManifest = { type: 'module' };
const workspaceMalformedReason =
    'workspace protocol is yarn/pnpm/bun-specific; resolved at install time by the workspace,' +
    ' not valid in a published manifest';

function registerExternalDependencyGroupingTests(): void {
    test('groupExternalDependencies returns empty groups when the bundle has no external dependencies', function () {
        assert.deepStrictEqual(
            groupExternalDependencies({ externalDependencies: new Map() }, baseMainPackageManifest, []),
            {
                dependencies: {},
                peerDependencies: {}
            }
        );
    });

    test('groupExternalDependencies routes a direct dependency version to dependencies', function () {
        const groupedDependencies = groupExternalDependencies(
            { externalDependencies: new Map([ [ 'left-pad', externalDependency('left-pad') ] ]) },
            { ...baseMainPackageManifest, dependencies: { 'left-pad': '^1.0.0' } },
            []
        );
        assert.deepStrictEqual(
            groupedDependencies,
            { dependencies: { 'left-pad': '^1.0.0' }, peerDependencies: {} }
        );
    });

    test('groupExternalDependencies routes a peer dependency version to peerDependencies', function () {
        const groupedDependencies = groupExternalDependencies(
            { externalDependencies: new Map([ [ 'react', externalDependency('react') ] ]) },
            { ...baseMainPackageManifest, peerDependencies: { react: '^19.0.0' } },
            []
        );
        assert.deepStrictEqual(
            groupedDependencies,
            { dependencies: {}, peerDependencies: { react: '^19.0.0' } }
        );
    });

    test('groupExternalDependencies prefers peerDependencies over dependencies when the dep is in both', function () {
        const groupedDependencies = groupExternalDependencies(
            { externalDependencies: new Map([ [ 'react', externalDependency('react') ] ]) },
            {
                ...baseMainPackageManifest,
                dependencies: { react: '^18.0.0' },
                peerDependencies: { react: '^19.0.0' }
            },
            []
        );
        assert.deepStrictEqual(
            groupedDependencies,
            { dependencies: {}, peerDependencies: { react: '^19.0.0' } }
        );
    });

    test('groupExternalDependencies uses a declared dependency even when its name exists on the prototype', function () {
        const externalDependencies = new Map([ [ 'constructor', externalDependency('constructor') ] ]);
        const manifest: MainPackageManifest = {
            ...baseMainPackageManifest,
            dependencies: { constructor: '^1.0.0' },
            peerDependencies: {}
        };
        assert.deepStrictEqual(groupExternalDependencies({ externalDependencies }, manifest, []), {
            dependencies: { constructor: '^1.0.0' },
            peerDependencies: {}
        });
    });

    test('groupExternalDependencies throws when the main package.json does not declare the dependency', function () {
        const externalDependencies = new Map([ [ 'constructor', externalDependency('constructor') ] ]);
        const manifest: MainPackageManifest = { ...baseMainPackageManifest, dependencies: {}, peerDependencies: {} };
        assert.throws(function () {
            groupExternalDependencies({ externalDependencies }, manifest, []);
        }, {
            message:
                'Couldn’t determine version number of constructor, because it is not listed in the main package.json'
        });
    });
}

function registerExternalDependencyPolicyTests(): void {
    test('groupExternalDependencies throws a mutable-specifier message when a dep uses a git url', function () {
        const expected = [
            "Refusing to publish: 1 dependency uses a mutable specifier, which bypasses the npm registry's integrity guarantees:",
            '  - "react" → "git+https://github.com/our-fork/react#v18.0.0" (git)',
            'Add the dep name to dependencyPolicy.allowMutableSpecifiers to allow this on purpose.'
        ]
            .join('\n');
        try {
            groupExternalDependencies(
                { externalDependencies: new Map([ [ 'react', externalDependency('react') ] ]) },
                {
                    ...baseMainPackageManifest,
                    dependencies: { react: 'git+https://github.com/our-fork/react#v18.0.0' }
                },
                []
            );
            assert.fail('Expected groupExternalDependencies() to throw but it did not');
        } catch (error: unknown) {
            assert.strictEqual((error as Error).message, expected);
        }
    });

    test('groupExternalDependencies throws a malformed-specifier message when a dep uses workspace:', function () {
        const expected = [
            'Refusing to publish: 1 dependency has a specifier that npm cannot publish:',
            `  - "shared-utils" → "workspace:*" (${workspaceMalformedReason})`,
            'Replace with a registry version (e.g. "^1.2.3"). Mutable-specifier allow-listing does not apply here.'
        ]
            .join('\n');
        try {
            groupExternalDependencies(
                { externalDependencies: new Map([ [ 'shared-utils', externalDependency('shared-utils') ] ]) },
                { ...baseMainPackageManifest, dependencies: { 'shared-utils': 'workspace:*' } },
                []
            );
            assert.fail('Expected groupExternalDependencies() to throw but it did not');
        } catch (error: unknown) {
            assert.strictEqual((error as Error).message, expected);
        }
    });

    test('groupExternalDependencies prefers a malformed-specifier error over a mutable one', function () {
        try {
            groupExternalDependencies(
                {
                    externalDependencies: new Map([
                        [ 'shared-utils', externalDependency('shared-utils') ],
                        [ 'react', externalDependency('react') ]
                    ])
                },
                {
                    ...baseMainPackageManifest,
                    dependencies: {
                        'shared-utils': 'workspace:*',
                        react: 'git+https://github.com/foo/bar#v1'
                    }
                },
                []
            );
            assert.fail('Expected groupExternalDependencies() to throw but it did not');
        } catch (error: unknown) {
            assert.match((error as Error).message, /npm cannot publish/u);
        }
    });

    test('groupExternalDependencies lets a mutable specifier through when its name is in allowMutableSpecifiers', function () {
        const groupedDependencies = groupExternalDependencies(
            { externalDependencies: new Map([ [ 'react', externalDependency('react') ] ]) },
            {
                ...baseMainPackageManifest,
                dependencies: { react: 'git+https://github.com/our-fork/react#v18.0.0' }
            },
            [ 'react' ]
        );
        assert.deepStrictEqual(
            groupedDependencies,
            {
                dependencies: { react: 'git+https://github.com/our-fork/react#v18.0.0' },
                peerDependencies: {}
            }
        );
    });

    test('groupExternalDependencies throws when an allowMutableSpecifiers entry matches no rejected dep', function () {
        const expected = [
            'Refusing to publish: 1 entry in dependencyPolicy.allowMutableSpecifiers is not in use:',
            '  - "old-vendored-pkg"',
            'Remove unused entries ; they reflect stale exceptions to the integrity policy.'
        ]
            .join('\n');
        try {
            groupExternalDependencies(
                { externalDependencies: new Map([ [ 'left-pad', externalDependency('left-pad') ] ]) },
                { ...baseMainPackageManifest, dependencies: { 'left-pad': '^1.0.0' } },
                [ 'old-vendored-pkg' ]
            );
            assert.fail('Expected groupExternalDependencies() to throw but it did not');
        } catch (error: unknown) {
            assert.strictEqual((error as Error).message, expected);
        }
    });

    test('groupExternalDependencies prefers a mutable error over an unused-allow-list error', function () {
        try {
            groupExternalDependencies(
                { externalDependencies: new Map([ [ 'react', externalDependency('react') ] ]) },
                { ...baseMainPackageManifest, dependencies: { react: 'git+https://github.com/foo/bar#v1' } },
                [ 'old-vendored-pkg' ]
            );
            assert.fail('Expected groupExternalDependencies() to throw but it did not');
        } catch (error: unknown) {
            assert.match((error as Error).message, /uses a mutable specifier/u);
        }
    });
}

suite('external-dependency-classification', function () {
    registerExternalDependencyGroupingTests();
    registerExternalDependencyPolicyTests();
});
