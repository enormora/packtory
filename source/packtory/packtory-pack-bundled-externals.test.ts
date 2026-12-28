import assert from 'node:assert';
import { suite, test } from 'mocha';
import { fake } from 'sinon';
import { Result } from 'true-myth';
import type { ExternalDependencySource } from '../vendor-materializer/vendor-materializer.ts';
import {
    baseOptions,
    createDependencies,
    makeResolvedPackage,
    validatePackFixtureConfiguration,
    type ResolvedPackageOverrides
} from '../test-libraries/packtory-pack-test-support.ts';
import { createRunPackValidated } from './packtory-pack.ts';

type VendorClosureScenario = {
    readonly description: string;
    readonly packages: readonly ResolvedPackageOverrides[];
    readonly dependencySources: readonly ExternalDependencySource[];
};

const scenarios: readonly VendorClosureScenario[] = [
    {
        description: 'vendors deduplicated externals from the complete bundled dependency tree',
        packages: [
            { bundleDependencyNames: [ 'package-b' ], externalDependencyNames: [ 'direct' ] },
            {
                name: 'package-b',
                bundleDependencyNames: [ 'package-d' ],
                externalDependencyNames: [ 'direct', 'middle' ]
            },
            {
                name: 'package-d',
                bundleDependencyNames: [ 'package-b' ],
                externalDependencyNames: [ 'leaf' ]
            },
            { name: 'unbundled', externalDependencyNames: [ 'unused' ] }
        ],
        dependencySources: [ { initialDependencyNames: [ 'direct', 'middle', 'leaf' ], projectFolder: '/repo' } ]
    },
    {
        description: 'preserves each bundled package source folder for installed dependency resolution',
        packages: [
            {
                bundleDependencyNames: [ 'package-b' ],
                externalDependencyNames: [ 'direct' ],
                sourcesFolder: '/repo/a'
            },
            { name: 'package-b', externalDependencyNames: [ 'leaf' ], sourcesFolder: '/repo/b' }
        ],
        dependencySources: [
            { initialDependencyNames: [ 'direct' ], projectFolder: '/repo/a' },
            { initialDependencyNames: [ 'leaf' ], projectFolder: '/repo/b' }
        ]
    }
];

suite('packtory-pack bundled externals', function () {
    for (const scenario of scenarios) {
        test(scenario.description, async function () {
            const materializer = fake.resolves(
                Result.ok({ entries: [], packageNames: [], peerRequirements: new Map() })
            );
            const { dependencies, fakes } = createDependencies({
                materializerSpy: materializer,
                resolveResult: Result.ok(scenario.packages.map(makeResolvedPackage))
            });
            const result = await createRunPackValidated(dependencies)(
                validatePackFixtureConfiguration(),
                { ...baseOptions, vendorDependencies: true },
                fakes.resolveAndLinkAll
            );

            assert.deepStrictEqual(result.isOk ? result.value : result.error, undefined);
            assert.deepStrictEqual(materializer.args, [ [ { dependencySources: scenario.dependencySources } ] ]);
            assert.strictEqual(fakes.packEmitterPack.callCount, 1);
        });
    }
});
