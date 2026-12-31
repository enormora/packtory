import assert from 'node:assert';
import { suite, test } from 'mocha';
import { evaluated } from '../../../source/dead-code-eliminator/evaluation/primitive-value.ts';
import { importChain, layeredImports, reexportChain } from '../../../source/test-libraries/package-chain-fixtures.ts';
import { valueWithPackage } from '../../../source/test-libraries/package-evaluation-fixtures.ts';

const formatter = 'export const wrap = (input) => "[" + input + "]";';

suite('package evaluation limits', function () {
    for (
        const [ name, files, expected ] of [
            [ '64 re-export hops', reexportChain(64, formatter), evaluated('[a]') ],
            [ '65 re-export hops', reexportChain(65, formatter), undefined ],
            [ 'a chain at the expansion limit', importChain(256, formatter), evaluated('[a]') ],
            [ 'a chain beyond the expansion limit', importChain(257, formatter), undefined ],
            [
                'a chain at the expansion limit that returns to the entry',
                { ...importChain(256, formatter), 'link-255.js': 'import "./index.js";' },
                evaluated('[a]')
            ],
            [ 'a layered graph with many paths', layeredImports(12, formatter), evaluated('[a]') ]
        ] as const
    ) {
        test(`reads a package export through ${name}`, function () {
            assert.deepStrictEqual(
                valueWithPackage('all', 'import { wrap } from "color-lib";\nconst value = wrap("a");', files),
                expected
            );
        });
    }
});
