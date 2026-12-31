import assert from 'node:assert';
import { suite, test } from 'mocha';
import { importChain, layeredImports } from '../../test-libraries/package-chain-fixtures.ts';
import { createPackageEntry } from '../../test-libraries/package-module-fixture.ts';
import { packageGraphIsSelfContained } from './package-module-graph.ts';

suite('package module graph', function () {
    for (
        const [ name, files, expected ] of [
            [ 'a chain of 256 modules', importChain(256, ''), true ],
            [ 'a chain of 257 modules', importChain(257, ''), false ],
            [
                'a chain of 256 modules that returns to the entry',
                { ...importChain(256, ''), 'link-255.js': 'import "./index.js";' },
                true
            ],
            [ 'a layered graph with more paths than modules', layeredImports(12, ''), true ]
        ] as const
    ) {
        test(`${expected ? 'accepts' : 'rejects'} ${name}`, function () {
            assert.strictEqual(packageGraphIsSelfContained(createPackageEntry(files)), expected);
        });
    }
});
