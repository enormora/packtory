import assert from 'node:assert';
import {
    assert as assertProperty,
    constantFrom,
    integer,
    oneof,
    property as defineProperty,
    stringMatching,
    tuple
} from 'fast-check';
import { suite, test } from 'mocha';
import { classifySpecifier } from './specifier-classifier.ts';

const packageNameArbitrary = stringMatching(/^[a-z][\da-z-]{0,8}$/u);

const versionArbitrary = tuple(
    integer({ min: 0, max: 99 }),
    integer({ min: 0, max: 99 }),
    integer({ min: 0, max: 99 })
)
    .map(function ([ major, minor, patch ]) {
        return `${major}.${minor}.${patch}`;
    });

const registryNestedSpecifierArbitrary = oneof(
    versionArbitrary,
    versionArbitrary.map(function (version) {
        return `^${version}`;
    }),
    versionArbitrary.map(function (version) {
        return `~${version}`;
    }),
    constantFrom('latest', 'next', 'beta')
);

suite('specifier-classifier', function () {
    test('classify(alias) bucket matches classify(nestedSpecifier) bucket for registry sub-specs', async function () {
        await assertProperty(
            defineProperty(
                packageNameArbitrary,
                packageNameArbitrary,
                registryNestedSpecifierArbitrary,
                function (alias, target, nestedSpecifier) {
                    const aliasResult = classifySpecifier(alias, `npm:${target}@${nestedSpecifier}`);
                    const directResult = classifySpecifier(target, nestedSpecifier);

                    assert.strictEqual(aliasResult.kind, directResult.kind);
                }
            )
        );
    });
});
