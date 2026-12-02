import assert from 'node:assert';
import { suite, test } from 'mocha';
import { explicitExecutableTargetPaths } from './published-package.ts';

suite('published-package', function () {
    test('explicitExecutableTargetPaths() returns an empty set when executableField is undefined', function () {
        const result = explicitExecutableTargetPaths({ executableField: undefined });
        assert.deepStrictEqual(result, new Set<string>());
    });

    test('explicitExecutableTargetPaths() collects target paths from a record executableField', function () {
        const result = explicitExecutableTargetPaths({ executableField: { foo: './foo.js', bar: './bar.js' } });
        assert.deepStrictEqual(result, new Set([ 'foo.js', 'bar.js' ]));
    });
});
