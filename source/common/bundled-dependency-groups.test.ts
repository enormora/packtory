import assert from 'node:assert';
import { suite, test } from 'mocha';
import {
    bundledDependencyGroup,
    bundledDependencyGroups,
    bundledDependencyLookupOrder
} from './bundled-dependency-groups.ts';

suite('bundled-dependency-groups', function () {
    test('group descriptors preserve config order and lookup priority', function () {
        assert.deepStrictEqual(bundledDependencyGroups(), [
            bundledDependencyGroup.bundle,
            bundledDependencyGroup.peer
        ]);
        assert.deepStrictEqual(bundledDependencyLookupOrder(), [
            bundledDependencyGroup.peer,
            bundledDependencyGroup.bundle
        ]);
    });
});
