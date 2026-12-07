import assert from 'node:assert';
import { Package, type Problem } from '@arethetypeswrong/core';
import { problemKindInfo as problemKindInformation } from '@arethetypeswrong/core/problems';
import { suite, test } from 'mocha';
import { fake, type SinonSpy } from 'sinon';
import { checkPublishedPackage } from '../../test-libraries/check-fixtures.ts';
import {
    analyzedPackageResolution,
    untypedPackageResolution
} from '../../test-libraries/package-resolution-fixtures.ts';
import {
    createPackageResolutionAnalyzer,
    type PackageResolutionDependencies
} from './type-script-package-resolution.ts';
import type { PackageResolutionAnalyzer } from './type-script-integrity.ts';
import type { PackageResolutionReport } from './type-script-resolution-summary.ts';

type CheckPackage = PackageResolutionDependencies['checkPackage'];
type Overrides = {
    readonly checkPackage?: SinonSpy<Parameters<CheckPackage>, ReturnType<CheckPackage>>;
    readonly problemAffectsResolutionKind?: PackageResolutionDependencies['problemAffectsResolutionKind'];
    readonly problemAffectsEntrypointResolution?: PackageResolutionDependencies['problemAffectsEntrypointResolution'];
};

const commonJavaScriptResolvesToEcmaScriptModule: Problem = {
    kind: 'CJSResolvesToESM',
    entrypoint: './feature',
    resolutionKind: 'bundler'
};

function analyzerFor(overrides: Overrides = {}): PackageResolutionAnalyzer {
    const {
        checkPackage = fake.resolves(untypedPackageResolution),
        problemAffectsResolutionKind = fake.returns(true),
        problemAffectsEntrypointResolution = fake.returns(true)
    } = overrides;

    return createPackageResolutionAnalyzer({
        storage: {
            async read() {
                return null;
            },
            async write() {
                return false;
            }
        },
        Package,
        checkPackage,
        problemKindInformation,
        problemAffectsResolutionKind,
        problemAffectsEntrypointResolution
    });
}

async function analyzeWith(overrides: Overrides): Promise<PackageResolutionReport> {
    return await analyzerFor(overrides)(
        checkPublishedPackage('package', '{"name":"package"}', { 'index.d.ts': 'export declare const value: number;' }),
        [ 'node16-esm', 'bundler' ]
    );
}

suite('type-script-package-resolution', function () {
    test('checks an in-memory package built from the manifest and every packaged file', async function () {
        const checkPackage = fake(async function (typesPackage: Package) {
            const { packageName, packageVersion } = typesPackage;
            assert.strictEqual(packageName, 'package');
            assert.strictEqual(packageVersion, '0.0.0');
            assert.deepStrictEqual(
                typesPackage.listFiles().toSorted(function (left, right) {
                    return left.localeCompare(right);
                }),
                [
                    '/node_modules/package/index.d.ts',
                    '/node_modules/package/package.json'
                ]
            );
            assert.strictEqual(typesPackage.readFile('/node_modules/package/package.json'), '{"name":"package"}');
            assert.strictEqual(
                typesPackage.readFile('/node_modules/package/index.d.ts'),
                'export declare const value: number;'
            );
            return untypedPackageResolution;
        });

        await analyzeWith({ checkPackage });
        assert.strictEqual(checkPackage.callCount, 1);
    });

    test('reports missing declarations when the package exposes no types', async function () {
        const report = await analyzeWith({ checkPackage: fake.resolves(untypedPackageResolution) });

        assert.deepStrictEqual(report, { kind: 'missing-declarations' });
    });

    test('reports the declared entrypoints and no problems for a package without problems', async function () {
        const report = await analyzeWith({
            checkPackage: fake.resolves(analyzedPackageResolution('package', [ '.', './feature' ], []))
        });

        assert.deepStrictEqual(report, { kind: 'analyzed', entrypoints: [ '.', './feature' ], problems: [] });
    });

    test('reports the resolution kinds and entrypoints a problem affects', async function () {
        const report = await analyzeWith({
            checkPackage: fake.resolves(
                analyzedPackageResolution(
                    'package',
                    [ '.', './feature' ],
                    [ commonJavaScriptResolvesToEcmaScriptModule ]
                )
            ),
            problemAffectsResolutionKind: fake(function (_problem: unknown, resolutionKind: string) {
                return resolutionKind === 'bundler';
            }),
            problemAffectsEntrypointResolution: fake(function (_problem: unknown, entrypoint: string) {
                return entrypoint === './feature';
            })
        });

        assert.deepStrictEqual(report, {
            kind: 'analyzed',
            entrypoints: [ '.', './feature' ],
            problems: [
                {
                    kind: 'CJSResolvesToESM',
                    shortDescription: 'ESM (dynamic import only)',
                    affectedResolutionKinds: [ 'bundler' ],
                    affectedEntrypoints: [ './feature' ]
                }
            ]
        });
    });

    test('asks the checker about every requested resolution kind and entrypoint', async function () {
        const problem = commonJavaScriptResolvesToEcmaScriptModule;
        const resolutionAnalysis = analyzedPackageResolution('package', [ '.', './feature' ], [ problem ]);
        const problemAffectsResolutionKind = fake.returns(false);
        const problemAffectsEntrypointResolution = fake.returns(false);

        await analyzeWith({
            checkPackage: fake.resolves(resolutionAnalysis),
            problemAffectsResolutionKind,
            problemAffectsEntrypointResolution
        });

        assert.deepStrictEqual(problemAffectsResolutionKind.args, [
            [ problem, 'node16-esm', resolutionAnalysis ],
            [ problem, 'bundler', resolutionAnalysis ]
        ]);
        assert.deepStrictEqual(problemAffectsEntrypointResolution.args, [
            [ problem, '.', 'node16-esm', resolutionAnalysis ],
            [ problem, '.', 'bundler', resolutionAnalysis ],
            [ problem, './feature', 'node16-esm', resolutionAnalysis ],
            [ problem, './feature', 'bundler', resolutionAnalysis ]
        ]);
    });
});
