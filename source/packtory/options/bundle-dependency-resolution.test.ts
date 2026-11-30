import assert from 'node:assert';
import { suite, test } from 'mocha';
import type { PackageWithPlan } from '../../configuration/package-graph-builder.ts';
import { validConfigurationWithoutRegistryFixture } from '../../test-libraries/configuration-fixtures.ts';
import { bindPublicationDependencySchedule } from './bundle-dependency-resolution.ts';

const roots = { main: { javaScript: 'index.js' } } as const;

suite('bundle-dependency-resolution', function () {
    test('delivers dependency results in configured order across earlier generations', function () {
        const { dependencyTopology } = validConfigurationWithoutRegistryFixture({
            packages: [
                { name: 'peer', roots },
                { name: 'transitive', roots },
                { name: 'second', roots },
                { name: 'first', roots, bundleDependencies: [ 'transitive' ] },
                {
                    name: 'app',
                    roots,
                    bundleDependencies: [ 'first', 'second' ],
                    bundlePeerDependencies: [ 'peer' ]
                }
            ]
        });
        type Bundle = string | undefined;
        const schedule = bindPublicationDependencySchedule<PackageWithPlan, Bundle>(
            dependencyTopology.generations
        );

        for (const generation of schedule) {
            for (const { packagePlan: { packageConfiguration: configuration }, complete } of generation) {
                complete(configuration.name === 'peer' ? undefined : configuration.name);
            }
        }

        assert.deepStrictEqual(schedule[0]?.[0].completedDependencies(), {
            bundleDependencies: [],
            bundlePeerDependencies: [],
            bundleDependencyClosure: []
        });
        assert.deepStrictEqual(schedule[2]?.[0].completedDependencies(), {
            bundleDependencies: [ 'first', 'second' ],
            bundlePeerDependencies: [ undefined ],
            bundleDependencyClosure: [ 'first', 'second', undefined, 'transitive' ]
        });
    });
});
