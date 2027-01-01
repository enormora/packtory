import assert from 'node:assert';
import { suite, test } from 'mocha';
import { Result } from 'true-myth';
import type { PackageForBuild } from './configuration.ts';
import { resolvePackageRoots } from './root-configuration-validation.ts';
import { validateConfigurationWithoutRegistry } from './validation.ts';

const librarySource = { javaScript: 'runtime/parse.js', declarationFile: 'types/parse.d.mts' };
const privateSource = { javaScript: 'worker.js' };
const libraryEntry = { source: librarySource, specifiers: [ '.', './parse' ], binNames: [ 'parse', 'parse-file' ] };

function configurationFor(entries: Readonly<Record<string, unknown>>): unknown {
    return {
        commonPackageSettings: {
            sourcesFolder: 'dist',
            mainPackageManifest: { type: 'module' },
            publishSettings: { access: 'public' },
            includeSourceMapFiles: true
        },
        packages: [ { name: 'parser', ...entries } ]
    };
}

function scheduleEntries(entries: Readonly<Record<string, unknown>>): PackageForBuild {
    const result = validateConfigurationWithoutRegistry(configurationFor(entries));
    assert.ok(result.isOk, JSON.stringify(result));
    return result.value.packageGenerations[0][0];
}

suite('package entries', function () {
    suite('scheduled entries', function () {
        test('schedules a shared source once for multiple specifiers and executable names', function () {
            const { roots, surface } = scheduleEntries({
                publicEntries: { parser: libraryEntry },
                privateEntries: { worker: privateSource }
            });
            assert.deepStrictEqual(
                { roots, surface },
                {
                    roots: { parser: librarySource, worker: privateSource },
                    surface: {
                        mode: 'explicit',
                        packageInterface: {
                            modules: [ { root: 'parser', export: '.' }, { root: 'parser', export: './parse' } ],
                            executables: [ { root: 'parser', name: 'parse' }, { root: 'parser', name: 'parse-file' } ],
                            privateRoots: [ 'worker' ]
                        }
                    }
                }
            );
        });

        test('schedules declaration-only and JSON sources under their declared specifiers', function () {
            const schemaSource = { json: 'schema.json' };
            const typesSource = { declarationFile: 'types/index.d.ts' };
            const { roots, surface } = scheduleEntries({
                publicEntries: {
                    schema: { source: schemaSource, specifiers: [ './schema' ] },
                    types: { source: typesSource, specifiers: [ '.' ] }
                }
            });
            assert.deepStrictEqual(
                { roots, surface },
                {
                    roots: { schema: schemaSource, types: typesSource },
                    surface: {
                        mode: 'explicit',
                        packageInterface: {
                            modules: [ { root: 'schema', export: './schema' }, { root: 'types', export: '.' } ]
                        }
                    }
                }
            );
        });

        test('schedules an executable-only entry without a module export', function () {
            const { surface } = scheduleEntries({
                publicEntries: {
                    parser: { source: librarySource, binNames: [ 'parse' ] }
                }
            });
            assert.deepStrictEqual(surface, {
                mode: 'explicit',
                packageInterface: {
                    executables: [ { root: 'parser', name: 'parse' } ]
                }
            });
        });

        test('schedules an empty public entries map in files-only mode', function () {
            const { roots, surface } = scheduleEntries({ publicEntries: {} });
            assert.deepStrictEqual({ roots, surface }, { roots: {}, surface: { mode: 'files' } });
        });

        test('normalizes a files-only package to settings without a package interface', function () {
            const result = validateConfigurationWithoutRegistry(configurationFor({
                publicEntries: {},
                privateEntries: {}
            }));
            assert.ok(result.isOk, JSON.stringify(result));
            assert.deepStrictEqual(result.value.packtoryConfiguration.packages, [ { name: 'parser', roots: {} } ]);
        });
    });

    test('rejects a package without a root or entry layout', function () {
        const result = resolvePackageRoots({ name: 'parser' });
        assert.deepStrictEqual(result, Result.err([ 'Package "parser" must declare roots or publicEntries' ]));
    });

    const invalidEntries = [
        {
            reason: 'duplicate entry names across public and private entries',
            configuration: { publicEntries: { parser: libraryEntry }, privateEntries: { parser: privateSource } },
            issue: 'Package "parser" root "parser" cannot be both public and private'
        },
        {
            reason: 'private entries without a public entry',
            configuration: { publicEntries: {}, privateEntries: { worker: privateSource } },
            issue: 'Package "parser" must declare a public entry when private entries are present'
        },
        {
            reason: 'private entries without a public entries map',
            configuration: { privateEntries: { worker: privateSource } },
            issue: 'Package "parser" must declare publicEntries when privateEntries is configured'
        },
        {
            reason: 'entries mixed with legacy roots',
            configuration: { roots: {}, publicEntries: { parser: libraryEntry } },
            issue: 'Package "parser" cannot combine package entries with roots, defaultModuleRoot or packageInterface'
        },
        {
            reason: 'private entries mixed with legacy roots',
            configuration: { roots: { parser: librarySource }, privateEntries: { worker: privateSource } },
            issue: 'Package "parser" cannot combine package entries with roots, defaultModuleRoot or packageInterface'
        },
        {
            reason: 'entries mixed with defaultModuleRoot',
            configuration: { defaultModuleRoot: 'parser', publicEntries: { parser: libraryEntry } },
            issue: 'Package "parser" cannot combine package entries with roots, defaultModuleRoot or packageInterface'
        },
        {
            reason: 'entries mixed with packageInterface',
            configuration: {
                packageInterface: { modules: [ { root: 'parser', export: '.' } ] },
                publicEntries: { parser: libraryEntry }
            },
            issue: 'Package "parser" cannot combine package entries with roots, defaultModuleRoot or packageInterface'
        },
        {
            reason: 'duplicate public specifiers',
            configuration: { publicEntries: { parser: { ...libraryEntry, specifiers: [ '.', '.' ] } } },
            issue: 'Package "parser" declares duplicate export key "."'
        },
        {
            reason: 'duplicate bin names',
            configuration: { publicEntries: { parser: { ...libraryEntry, binNames: [ 'parse', 'parse' ] } } },
            issue: 'Package "parser" declares duplicate bin name "parse"'
        }
    ];
    for (const { reason, configuration, issue } of invalidEntries) {
        test(`rejects ${reason}`, function () {
            const result = validateConfigurationWithoutRegistry(configurationFor(configuration));
            assert.deepStrictEqual(result, Result.err([ issue ]));
        });
    }

    const malformedEntries = [
        { reason: 'a missing exposure', entry: { source: librarySource } },
        { reason: 'an empty specifier list', entry: { source: librarySource, specifiers: [] } },
        {
            reason: 'a specifier without a package-relative prefix',
            entry: { source: librarySource, specifiers: [ 'parse' ] }
        },
        {
            reason: 'an executable JSON entry even when it exposes a module',
            entry: { source: { json: 'schema.json' }, specifiers: [ './schema' ], binNames: [ 'parse' ] }
        }
    ];
    for (const { reason, entry } of malformedEntries) {
        test(`rejects ${reason}`, function () {
            const result = validateConfigurationWithoutRegistry(configurationFor({ publicEntries: { parser: entry } }));
            assert.strictEqual(result.isErr, true);
        });
    }
});
