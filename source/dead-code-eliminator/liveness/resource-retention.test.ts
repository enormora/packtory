import assert from 'node:assert';
import { suite, test } from 'mocha';
import { analyzedBundle, analyzedBundleResource } from '../../test-libraries/bundle-fixtures.ts';
import { pruneContents } from './resource-retention.ts';

suite('resource retention', function () {
    test('closes cyclic dependencies once and removes maps of pruned resources', function () {
        let dependencyReads = 0;
        const entry = {
            ...analyzedBundleResource('/source/index.js'),
            get directDependencies() {
                dependencyReads += 1;
                assert.ok(dependencyReads <= 1, 'Retained resources must not be expanded twice');
                return new Set([ 'helper.js', 'missing.js' ]);
            }
        };
        const contents = [
            entry,
            analyzedBundleResource('/source/helper.js', { directDependencies: new Set([ 'index.js' ]) }),
            analyzedBundleResource('/source/unused.js'),
            analyzedBundleResource('/source/unused.js.map'),
            analyzedBundleResource('/source/index.js.map'),
            analyzedBundleResource('/source/data.json')
        ];
        const retained = pruneContents(analyzedBundle(), contents, true, undefined);
        assert.deepStrictEqual(
            retained.map(function (resource) {
                return resource.fileDescription.targetFilePath;
            }),
            [ 'index.js', 'helper.js', 'index.js.map', 'data.json' ]
        );
        assert.strictEqual(dependencyReads, 1);
    });

    test('retains an unreferenced module with observable side effects', function () {
        const effect = analyzedBundleResource('/source/effect.js', {
            analysis: { sideEffectStatements: [ { line: 1, kind: 'expression statement' } ] }
        });
        const unused = analyzedBundleResource('/source/unused.js');
        assert.deepStrictEqual(pruneContents(analyzedBundle(), [ effect, unused ], true, undefined), [ effect ]);
    });

    test('keeps explicitly included maps even when their source is pruned', function () {
        const map = analyzedBundleResource('/source/unused.js.map', { isExplicitlyIncluded: true });
        assert.deepStrictEqual(
            pruneContents(analyzedBundle(), [ analyzedBundleResource('/source/unused.js'), map ], true, undefined),
            [ map ]
        );
    });

    test('traces why each resource was pruned', function () {
        const events: unknown[] = [];
        pruneContents(
            analyzedBundle({ name: 'package' }),
            [
                analyzedBundleResource('/source/index.js'),
                analyzedBundleResource('/source/unused.js'),
                analyzedBundleResource('/source/unused.js.map')
            ],
            true,
            {
                retention: undefined,
                collector: {
                    record(event: unknown) {
                        events.push(event);
                    }
                }
            }
        );
        assert.deepStrictEqual(events, [
            {
                type: 'file-pruned',
                bundleName: 'package',
                inputFilePath: '/source/unused.js',
                targetFilePath: 'unused.js',
                pruneKind: 'unreachable-resource'
            },
            {
                type: 'file-pruned',
                bundleName: 'package',
                inputFilePath: '/source/unused.js.map',
                targetFilePath: 'unused.js.map',
                pruneKind: 'paired-map-of-pruned-resource'
            }
        ]);
    });
});
