import assert from 'node:assert';
import { suite, test } from 'mocha';
import { assertDefined } from '../test-libraries/deep-subset-assertion.ts';
import type { PackageBeforeScheduling } from './configuration.ts';
import { bindPackageDependencies } from './dependency-existence-validation.ts';
import { schedulePackageGenerations } from './package-graph-builder.ts';

function packageWith(name: string, bundleDependencies: readonly string[]): PackageBeforeScheduling {
    return {
        name,
        bundleDependencies,
        roots: { main: { javaScript: 'index.js' } },
        sourcesFolder: 'source',
        mainPackageManifest: { type: 'module' },
        publishSettings: { access: 'public' },
        surface: { mode: 'implicit', defaultModuleRoot: 'main' }
    };
}

suite('package-graph-builder', function () {
    test('rejects an empty package roster', function () {
        const result = bindPackageDependencies<PackageBeforeScheduling>([]).andThen(schedulePackageGenerations);

        assert.ok(result.isErr);
        assert.deepStrictEqual(result.error, [ 'A package schedule requires at least one package' ]);
    });

    test('schedules independent packages together and dependency consumers later', function () {
        const result = bindPackageDependencies([
            packageWith('consumer', [ 'dependency' ]),
            packageWith('dependency', []),
            packageWith('independent', [])
        ])
            .andThen(schedulePackageGenerations);

        assert.ok(result.isOk);
        assert.partialDeepStrictEqual(result.value.packageGenerations, [
            [
                { name: 'dependency', bundleDependencyClosureNames: [] },
                { name: 'independent', bundleDependencyClosureNames: [] }
            ],
            [ { name: 'consumer', bundleDependencyClosureNames: [ 'dependency' ] } ]
        ]);
        const [ prerequisites, consumers ] = result.value.dependencyTopology.generations;
        assertDefined(consumers);
        assert.strictEqual(consumers[0].packagePlan.bundleDependencies[0], prerequisites[0].packagePlan.source);
    });

    test('rejects a dependency declared in both groups', function () {
        const consumer = {
            ...packageWith('consumer', [ 'dependency' ]),
            bundlePeerDependencies: [ 'dependency' ]
        };
        const roster = bindPackageDependencies([ consumer, packageWith('dependency', []) ]);
        assert.ok(roster.isOk);

        assert.throws(function () {
            schedulePackageGenerations(roster.value);
        }, { message: 'Edge from "consumer" to "dependency" already exists' });
    });
});
