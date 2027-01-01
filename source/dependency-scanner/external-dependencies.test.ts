import assert from 'node:assert';
import { suite, test } from 'mocha';
import { externalDependencyAtPaths } from '../test-libraries/bundle-fixtures.ts';
import {
    createExternalDependencyCollector,
    mergeExternalDependencies,
    type ExternalDependency
} from './external-dependencies.ts';

function asMap(...entries: readonly ExternalDependency[]): ReadonlyMap<string, ExternalDependency> {
    return new Map(entries.map(function (entry) {
        return [ entry.name, entry ];
    }));
}

suite('external-dependencies', function () {
    test('collects each distinct reference in order and snapshots the resulting dependencies', function () {
        const collector = createExternalDependencyCollector();
        const specifier = { name: 'lodash', sourceSpecifier: 'lodash/map', emittedSpecifier: 'lodash/map.js' };
        const alternative = { ...specifier, emittedSpecifier: 'lodash/map.mjs' };
        collector.addReferences([ specifier, alternative, specifier, alternative ], 'index.js');
        const first = collector.collect();
        collector.addReference('lodash', specifier, 'secondary.js');

        assert.deepStrictEqual(first.get('lodash'), {
            name: 'lodash',
            references: [
                { sourceSpecifier: 'lodash/map', emittedSpecifier: 'lodash/map.js', targetFilePath: 'index.js' },
                { sourceSpecifier: 'lodash/map', emittedSpecifier: 'lodash/map.mjs', targetFilePath: 'index.js' }
            ]
        });
        assert.deepStrictEqual(collector.collect().get('lodash')?.references.at(-1), {
            sourceSpecifier: 'lodash/map',
            emittedSpecifier: 'lodash/map.js',
            targetFilePath: 'secondary.js'
        });
    });

    test('mergeExternalDependencies returns the first map when the second is empty', function () {
        const firstDependencies = asMap(externalDependencyAtPaths('lodash', [ '/a.ts' ]));
        const merged = mergeExternalDependencies(firstDependencies, [ asMap() ]);
        assert.deepStrictEqual(Array.from(merged), Array.from(firstDependencies));
    });

    test('mergeExternalDependencies adds entries that exist only in the second map', function () {
        const merged = mergeExternalDependencies(
            asMap(externalDependencyAtPaths('lodash', [ '/a.ts' ])),
            [
                asMap(externalDependencyAtPaths('react', [ '/b.ts' ]))
            ]
        );
        assert.deepStrictEqual(Array.from(merged.keys()), [ 'lodash', 'react' ]);
    });

    test('mergeExternalDependencies unions the referencing paths for entries present in both maps', function () {
        const merged = mergeExternalDependencies(
            asMap(externalDependencyAtPaths('lodash', [ '/a.ts' ])),
            [
                asMap(externalDependencyAtPaths('lodash', [ '/b.ts' ]))
            ]
        );

        assert.deepStrictEqual(
            merged.get('lodash')?.references.map(function (reference) {
                return reference.targetFilePath;
            }),
            [ '/a.ts', '/b.ts' ]
        );
    });

    test('mergeExternalDependencies deduplicates duplicate references across files', function () {
        const merged = mergeExternalDependencies(
            asMap(externalDependencyAtPaths('lodash', [ '/a.ts', '/b.ts' ])),
            [
                asMap(externalDependencyAtPaths('lodash', [ '/b.ts', '/c.ts' ])),
                asMap(externalDependencyAtPaths('lodash', [ '/c.ts', '/d.ts' ]))
            ]
        );

        assert.deepStrictEqual(
            merged.get('lodash')?.references.map(function (reference) {
                return reference.targetFilePath;
            }),
            [ '/a.ts', '/b.ts', '/c.ts', '/d.ts' ]
        );
    });

    test('mergeExternalDependencies deduplicates duplicate dependency references', function () {
        const reference = { targetFilePath: '/a.ts', sourceSpecifier: 'lodash', emittedSpecifier: 'lodash' };
        const merged = mergeExternalDependencies(
            asMap({ name: 'lodash', references: [ reference ] }),
            [
                asMap({ name: 'lodash', references: [ reference ] })
            ]
        );

        assert.deepStrictEqual(merged.get('lodash')?.references, [ reference ]);
    });
});
