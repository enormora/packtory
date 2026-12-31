import assert from 'node:assert';
import { suite, test } from 'mocha';
import { createSymbolRetention } from './symbol-inspection.ts';
import type { SymbolRetentionTrace } from './trace.ts';

function completePass(
    retention: SymbolRetentionTrace,
    seed: string,
    references: readonly (readonly [string, string])[]
): void {
    const pass = retention.beginPass('example', new Set([ seed ]));
    for (const [ source, target ] of references) {
        pass.recordReference(source, target);
    }
    pass.complete();
}

suite('symbol retention passes', function () {
    test('preserves earlier paths and replaces paths reached again from a new seed', function () {
        const retention = createSymbolRetention();
        retention.recordSeed({
            type: 'local-seed-added',
            bundleName: 'example',
            bindingIdentifier: 'index.js::api',
            inputFilePath: '/source/index.js',
            line: 3,
            reason: 'entry-export'
        });
        completePass(retention, 'index.js::api', [
            [ 'index.js::api', 'index.js::helper' ],
            [ 'index.js::api', 'index.js::other' ],
            [ 'index.js::helper', 'index.js::leaf' ]
        ]);
        retention.recordSeed({
            type: 'cross-bundle-seed-added',
            bundleName: 'example',
            bindingIdentifier: 'index.js::requested',
            sourceBundleName: 'consumer',
            inputFilePath: '/consumer/index.js',
            line: 1,
            moduleSpecifier: 'example',
            reason: 'named-import'
        });
        completePass(retention, 'index.js::requested', [
            [ 'index.js::requested', 'index.js::helper' ],
            [ 'index.js::helper', 'index.js::fresh' ]
        ]);

        const paths = retention.pathsForPackage('example');
        assert.deepStrictEqual(paths.get('index.js::leaf'), [
            { binding: 'index.js::api', reason: 'entry-export', consumerPackage: undefined },
            { binding: 'index.js::helper', reason: 'identifier-reference', consumerPackage: undefined },
            { binding: 'index.js::leaf', reason: 'identifier-reference', consumerPackage: undefined }
        ]);
        assert.deepStrictEqual(paths.get('index.js::fresh'), [
            { binding: 'index.js::requested', reason: 'named-import', consumerPackage: 'consumer' },
            { binding: 'index.js::helper', reason: 'identifier-reference', consumerPackage: undefined },
            { binding: 'index.js::fresh', reason: 'identifier-reference', consumerPackage: undefined }
        ]);
    });

    test('explains nothing for a seed without a recorded reason', function () {
        const retention = createSymbolRetention();
        completePass(retention, 'index.js::api', [ [ 'index.js::api', 'index.js::helper' ] ]);

        assert.deepStrictEqual(retention.pathsForPackage('example'), new Map());
    });
});
