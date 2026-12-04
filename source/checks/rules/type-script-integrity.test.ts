import assert from 'node:assert';
import { suite, test } from 'mocha';
import { fake } from 'sinon';
import { bindFixtureRoots } from '../../test-libraries/bundle-fixtures.ts';
import type { PublishedCheckPackage } from '../rule.ts';
import type { PublishedPackageWithManifest } from '../../published-package/published-package.ts';
import { publishedCheckPackages, checkBundle, checkPublishedPackage } from '../../test-libraries/check-fixtures.ts';
import type { PackageResolutionAnalyzer, PackageResolutionReport } from './type-script-package-resolution.ts';
import {
    createTypeScriptIntegrityRule,
    type TypeScriptIntegrityDependencies,
    type TypeScriptIntegrityRule
} from './type-script-integrity.ts';

type CheckBundle = PublishedCheckPackage['bundle'];
type PackageResolutionArguments = Parameters<PackageResolutionAnalyzer>;
type PackageResolutionResponse = Promise<PackageResolutionReport>;

type RuleOverrides = {
    readonly analyzePackageResolution?: TypeScriptIntegrityDependencies['analyzePackageResolution'];
    readonly summarizeDeclarationIntegrity?: TypeScriptIntegrityDependencies['summarizeDeclarationIntegrity'];
};

const noProblemsReport: PackageResolutionReport = { kind: 'analyzed', entrypoints: [ '.' ], problems: [] };

function ruleFor(overrides: RuleOverrides = {}): TypeScriptIntegrityRule {
    const {
        analyzePackageResolution = fake.resolves(noProblemsReport),
        summarizeDeclarationIntegrity = fake.returns([])
    } = overrides;
    const fakeDependencies: TypeScriptIntegrityDependencies = {
        analyzePackageResolution,
        summarizeDeclarationIntegrity
    };

    return createTypeScriptIntegrityRule(fakeDependencies);
}

type Settings = {
    readonly typeScriptIntegrity: {
        readonly enabled: boolean;
        readonly checkJs?: boolean;
        readonly declarations?: 'all' | 'exports-graph';
    };
};

type RunOptions = {
    readonly rule: TypeScriptIntegrityRule;
    readonly settings: Settings | undefined;
    readonly publishedPackages: ReadonlyMap<string, PublishedPackageWithManifest>;
    readonly bundleNames: readonly string[];
};

async function runRule(options: RunOptions): Promise<readonly string[]> {
    return await options.rule.run({
        packages: publishedCheckPackages(
            options.bundleNames.map(function (bundleName) {
                return checkBundle(bundleName, [ 'index.js', 'index.d.ts' ]);
            }),
            options.publishedPackages
        ),
        settings: options.settings
    });
}

async function runRuleForBundles(
    rule: TypeScriptIntegrityRule,
    bundles: readonly CheckBundle[],
    publishedPackages: ReadonlyMap<string, PublishedPackageWithManifest>
): Promise<readonly string[]> {
    return await rule.run({
        packages: publishedCheckPackages(bundles, publishedPackages),
        settings: { typeScriptIntegrity: { enabled: true } }
    });
}

function publishedPackagesFor(...names: readonly string[]): ReadonlyMap<string, PublishedPackageWithManifest> {
    return new Map(
        names.map(function (name) {
            return [ name, checkPublishedPackage(name, '{"types":"./index.d.ts"}', { 'index.d.ts': 'export {};\n' }) ];
        })
    );
}

function executableOnlyBundle(hasDeclaration: boolean): CheckBundle {
    const base = checkBundle('package', hasDeclaration ? [ 'cli.js', 'cli.d.ts' ] : [ 'cli.js' ]);
    return bindFixtureRoots({
        ...base,
        roots: {
            commandLineInterface: {
                javaScript: {
                    content: '#!/usr/bin/env node\n',
                    isExecutable: true,
                    inputFilePath: 'cli.js',
                    targetFilePath: 'cli.js'
                },
                ...hasDeclaration
                    ? {
                        declarationFile: {
                            content: '',
                            isExecutable: false,
                            inputFilePath: 'cli.d.ts',
                            targetFilePath: 'cli.d.ts'
                        }
                    }
                    : {}
            }
        },
        surface: {
            mode: 'explicit',
            packageInterface: { executables: [ { root: 'commandLineInterface', name: 'package' } ] }
        }
    });
}

function moduleAndExecutableBundle(name: string): CheckBundle {
    const base = checkBundle(name, [ 'index.js', 'cli.js' ]);
    return bindFixtureRoots({
        ...base,
        roots: {
            main: {
                javaScript: {
                    content: '',
                    isExecutable: false,
                    inputFilePath: 'index.js',
                    targetFilePath: 'index.js'
                }
            },
            commandLineInterface: {
                javaScript: {
                    content: '',
                    isExecutable: true,
                    inputFilePath: 'cli.js',
                    targetFilePath: 'cli.js'
                }
            }
        },
        surface: {
            mode: 'explicit',
            packageInterface: {
                modules: [ { root: 'main', export: '.' } ],
                executables: [ { root: 'commandLineInterface', name } ]
            }
        }
    });
}

suite('type-script-integrity', function () {
    suite('packages without JavaScript', function () {
        test('accepts file-only packages without requiring module declarations', async function () {
            const analyzePackageResolution = fake.rejects(new Error('must not analyze a file-only package'));
            const summarizeDeclarationIntegrity = fake.throws(new Error('must not check declarations'));
            const source = checkBundle('configs', [ 'base.json' ]);
            const bundles: readonly CheckBundle[] = [
                bindFixtureRoots({ ...source, roots: {}, surface: { mode: 'files' } }),
                bindFixtureRoots({
                    ...source,
                    roots: {
                        main: {
                            json: {
                                inputFilePath: '/source/base.json',
                                targetFilePath: 'base.json',
                                content: '{}',
                                isExecutable: false
                            }
                        }
                    },
                    surface: { mode: 'implicit', defaultModuleRoot: 'main' }
                })
            ];
            for (const bundle of bundles) {
                assert.deepStrictEqual(
                    await runRuleForBundles(
                        ruleFor({ analyzePackageResolution, summarizeDeclarationIntegrity }),
                        [ bundle ],
                        publishedPackagesFor('configs')
                    ),
                    []
                );
            }
            assert.strictEqual(analyzePackageResolution.callCount, 0);
            assert.strictEqual(summarizeDeclarationIntegrity.callCount, 0);
        });

        test('checks declarations in packages with no runtime code', async function () {
            const analyzePackageResolution = fake.rejects(new Error('must not require runtime code'));
            const summarizeDeclarationIntegrity = fake.returns([ 'invalid declaration' ]);
            const source = checkBundle('types', [ 'index.d.ts' ]);
            const declaredBundle: CheckBundle = bindFixtureRoots({
                ...source,
                surface: source.rootLayout.declaredSurface,
                roots: {
                    main: {
                        declarationFile: {
                            inputFilePath: '/source/index.d.ts',
                            targetFilePath: 'index.d.ts',
                            content: 'export {};',
                            isExecutable: false
                        }
                    }
                }
            });
            assert.deepStrictEqual(
                await runRuleForBundles(ruleFor({ analyzePackageResolution, summarizeDeclarationIntegrity }), [
                    declaredBundle
                ], publishedPackagesFor('types')),
                [ 'invalid declaration' ]
            );
            assert.strictEqual(analyzePackageResolution.callCount, 0);
            assert.strictEqual(summarizeDeclarationIntegrity.callCount, 1);
        });
    });

    suite('configuration', function () {
        test('exposes the rule name and its schemas', function () {
            const rule = ruleFor();

            assert.strictEqual(rule.name, 'typeScriptIntegrity');
            assert.deepStrictEqual(rule.globalSchema.safeParse({ enabled: true }).success, true);
            assert.deepStrictEqual(rule.globalSchema.safeParse({ enabled: true, declarations: 'all' }).success, true);
            assert.deepStrictEqual(
                rule.globalSchema.safeParse({ enabled: true, declarations: 'exports-graph' }).success,
                true
            );
            assert.deepStrictEqual(rule.globalSchema.safeParse({ enabled: true, declarations: 'nope' }).success, false);
            assert.deepStrictEqual(rule.perPackageSchema.safeParse({}).success, true);
        });

        test('checks nothing when the rule is not configured', async function () {
            const analyzePackageResolution = fake.resolves(noProblemsReport);
            const summarizeDeclarationIntegrity = fake.returns([]);

            const issues = await runRule({
                rule: ruleFor({ analyzePackageResolution, summarizeDeclarationIntegrity }),
                settings: undefined,
                publishedPackages: publishedPackagesFor('package'),
                bundleNames: [ 'package' ]
            });

            assert.deepStrictEqual(issues, []);
            assert.strictEqual(analyzePackageResolution.callCount, 0);
            assert.strictEqual(summarizeDeclarationIntegrity.callCount, 0);
        });

        test('checks nothing when the rule is disabled', async function () {
            const analyzePackageResolution = fake.resolves(noProblemsReport);

            const issues = await runRule({
                rule: ruleFor({ analyzePackageResolution }),
                settings: { typeScriptIntegrity: { enabled: false } },
                publishedPackages: publishedPackagesFor('package'),
                bundleNames: [ 'package' ]
            });

            assert.deepStrictEqual(issues, []);
            assert.strictEqual(analyzePackageResolution.callCount, 0);
        });
    });

    suite('package resolution', function () {
        test('bounds concurrent compiler checks while validating every package', async function () {
            let active = 0;
            let maximumActive = 0;
            const analyzePackageResolution = fake(async function () {
                active += 1;
                maximumActive = Math.max(maximumActive, active);
                await Promise.resolve();
                active -= 1;
                return noProblemsReport;
            });
            const issues = await runRule({
                rule: ruleFor({ analyzePackageResolution }),
                settings: { typeScriptIntegrity: { enabled: true } },
                publishedPackages: publishedPackagesFor('first', 'second'),
                bundleNames: [ 'first', 'second' ]
            });
            assert.deepStrictEqual(issues, []);
            assert.strictEqual(analyzePackageResolution.callCount, 2);
            assert.strictEqual(maximumActive, 1);
        });

        test('analyzes package resolution for the checked resolution kinds', async function () {
            const analyzePackageResolution = fake.resolves(noProblemsReport);
            const publishedPackages = publishedPackagesFor('package');

            await runRule({
                rule: ruleFor({ analyzePackageResolution }),
                settings: { typeScriptIntegrity: { enabled: true } },
                publishedPackages,
                bundleNames: [ 'package' ]
            });

            assert.deepStrictEqual(analyzePackageResolution.args, [
                [ publishedPackages.get('package'), [ 'node16-esm', 'bundler' ] ]
            ]);
        });

        test('summarizes the reported resolution problems', async function () {
            const issues = await runRule({
                rule: ruleFor({
                    analyzePackageResolution: fake.resolves<PackageResolutionArguments, PackageResolutionResponse>({
                        kind: 'analyzed',
                        entrypoints: [ '.' ],
                        problems: [
                            {
                                kind: 'MissingExportEquals',
                                shortDescription: 'Missing `export =`',
                                affectedResolutionKinds: [ 'bundler' ],
                                affectedEntrypoints: [ '.' ]
                            }
                        ]
                    })
                }),
                settings: { typeScriptIntegrity: { enabled: true } },
                publishedPackages: publishedPackagesFor('package'),
                bundleNames: [ 'package' ]
            });

            assert.deepStrictEqual(issues, [
                'Package "package" failed TypeScript integrity: Missing `export =` ' +
                'affecting entrypoints "." in resolutions "bundler"'
            ]);
        });

        test('turns a failing package-resolution analysis into a check issue', async function () {
            const integrityRule = ruleFor({
                analyzePackageResolution: fake.rejects(
                    new Error('File not found: /node_modules/package/package.json')
                )
            });
            const issues = await runRule({
                rule: integrityRule,
                settings: { typeScriptIntegrity: { enabled: true } },
                publishedPackages: publishedPackagesFor('package'),
                bundleNames: [ 'package' ]
            });

            assert.deepStrictEqual(issues, [
                'Package "package" failed TypeScript integrity: Error: File not found: /node_modules/package/package.json'
            ]);
        });
    });

    test('checks all packaged declarations by default', async function () {
        const summarizeDeclarationIntegrity = fake.returns([]);
        const publishedPackages = publishedPackagesFor('package');

        await runRule({
            rule: ruleFor({ summarizeDeclarationIntegrity }),
            settings: { typeScriptIntegrity: { enabled: true } },
            publishedPackages,
            bundleNames: [ 'package' ]
        });

        assert.deepStrictEqual(summarizeDeclarationIntegrity.args, [
            [ 'package', publishedPackages.get('package'), 'all', publishedPackages ]
        ]);
    });

    test('reports JavaScript diagnostics when checkJs is enabled', async function () {
        const issues = await runRule({
            rule: ruleFor({
                summarizeDeclarationIntegrity(_name, _package, scope) {
                    return scope === 'javascript' ? [ 'missing runtime binding' ] : [];
                }
            }),
            settings: { typeScriptIntegrity: { enabled: true, checkJs: true } },
            publishedPackages: publishedPackagesFor('package'),
            bundleNames: [ 'package' ]
        });

        assert.deepStrictEqual(issues, [ 'missing runtime binding' ]);
    });

    test('checks the configured declarations mode', async function () {
        const summarizeDeclarationIntegrity = fake.returns([]);
        const publishedPackages = publishedPackagesFor('package');

        await runRule({
            rule: ruleFor({ summarizeDeclarationIntegrity }),
            settings: { typeScriptIntegrity: { enabled: true, declarations: 'exports-graph' } },
            publishedPackages,
            bundleNames: [ 'package' ]
        });

        assert.deepStrictEqual(summarizeDeclarationIntegrity.args, [
            [ 'package', publishedPackages.get('package'), 'exports-graph', publishedPackages ]
        ]);
    });

    test('reports resolution issues before declaration issues of every package', async function () {
        const issues = await runRule({
            rule: ruleFor({
                analyzePackageResolution: fake.resolves<PackageResolutionArguments, PackageResolutionResponse>({
                    kind: 'missing-declarations'
                }),
                summarizeDeclarationIntegrity: fake.returns([ 'declaration issue' ])
            }),
            settings: { typeScriptIntegrity: { enabled: true } },
            publishedPackages: publishedPackagesFor('package-a', 'package-b'),
            bundleNames: [ 'package-a', 'package-b' ]
        });

        assert.deepStrictEqual(issues, [
            'Package "package-a" does not expose TypeScript declarations',
            'declaration issue',
            'Package "package-b" does not expose TypeScript declarations',
            'declaration issue'
        ]);
    });

    suite('bin-only packages', function () {
        test('skips package resolution and declaration checks for untyped bin-only packages', async function () {
            const analyzePackageResolution = fake.resolves({ kind: 'missing-declarations' });
            const summarizeDeclarationIntegrity = fake.returns([ 'declaration issue' ]);

            const issues = await runRuleForBundles(
                ruleFor({ analyzePackageResolution, summarizeDeclarationIntegrity }),
                [ executableOnlyBundle(false) ],
                new Map([ [
                    'package',
                    checkPublishedPackage('package', '{"bin":{"package":"./cli.js"}}', { 'cli.js': '' })
                ] ])
            );

            assert.deepStrictEqual(issues, []);
            assert.strictEqual(analyzePackageResolution.callCount, 0);
            assert.strictEqual(summarizeDeclarationIntegrity.callCount, 0);
        });

        test('runs declaration integrity only for typed bin-only packages', async function () {
            const analyzePackageResolution = fake.resolves({ kind: 'missing-declarations' });
            const summarizeDeclarationIntegrity = fake.returns([ 'declaration issue' ]);
            const publishedPackage = checkPublishedPackage(
                'package',
                '{"exports":{".":{"types":"./cli.d.ts"}},"bin":{"package":"./cli.js"}}',
                { 'cli.js': '', 'cli.d.ts': 'export {};\n' }
            );

            const issues = await runRuleForBundles(
                ruleFor({ analyzePackageResolution, summarizeDeclarationIntegrity }),
                [ executableOnlyBundle(true) ],
                new Map([ [ 'package', publishedPackage ] ])
            );

            assert.deepStrictEqual(issues, [ 'declaration issue' ]);
            assert.strictEqual(analyzePackageResolution.callCount, 0);
            assert.deepStrictEqual(summarizeDeclarationIntegrity.args, [
                [ 'package', publishedPackage, 'all', new Map([ [ 'package', publishedPackage ] ]) ]
            ]);
        });

        test('runs declaration integrity when any bin-only root has declarations', async function () {
            const summarizeDeclarationIntegrity = fake.returns([ 'declaration issue' ]);
            const typedBundle = executableOnlyBundle(true);
            const bundle = bindFixtureRoots({
                ...typedBundle,
                roots: {
                    ...typedBundle.rootLayout.roots,
                    auxiliary: {
                        javaScript: {
                            content: '#!/usr/bin/env node\n',
                            isExecutable: true,
                            inputFilePath: 'auxiliary.js',
                            targetFilePath: 'auxiliary.js'
                        }
                    }
                },
                surface: {
                    mode: 'explicit' as const,
                    packageInterface: {
                        executables: [
                            { root: 'auxiliary', name: 'auxiliary' },
                            { root: 'commandLineInterface', name: 'package' }
                        ] as const
                    }
                }
            });

            const issues = await runRuleForBundles(
                ruleFor({ summarizeDeclarationIntegrity }),
                [ bundle ],
                publishedPackagesFor('package')
            );

            assert.deepStrictEqual(issues, [ 'declaration issue' ]);
        });

        test('checks package resolution normally when a package declares modules and executables', async function () {
            const analyzePackageResolution = fake.resolves({ kind: 'missing-declarations' });
            const summarizeDeclarationIntegrity = fake.returns([]);

            const issues = await runRuleForBundles(
                ruleFor({ analyzePackageResolution, summarizeDeclarationIntegrity }),
                [ moduleAndExecutableBundle('package') ],
                new Map([ [ 'package', checkPublishedPackage('package', '{"exports":{".":"./index.js"}}', {}) ] ])
            );

            assert.deepStrictEqual(issues, [ 'Package "package" does not expose TypeScript declarations' ]);
            assert.strictEqual(analyzePackageResolution.callCount, 1);
        });
    });
});
