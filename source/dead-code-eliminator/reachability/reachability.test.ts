import assert from 'node:assert';
import { suite, test } from 'mocha';
import { SyntaxKind } from 'ts-morph';
import {
    assertLocalValueExportIsReachable,
    assertReExportTargetIsReachable,
    externalSeedsStartingWith,
    fileBindingsFor,
    multiFileBindingsFor,
    reachabilityForLocalValueExport,
    reachabilityForReExportTarget,
    reportNoSideEffects
} from '../../test-libraries/reachability-test-support.ts';
import { bindingIdentifier } from './binding-identifier.ts';
import { buildReachabilityIndex, type ReachabilityInput } from './reachability.ts';

function reachabilityInput(
    files: ReachabilityInput['files'],
    entryPointFilePaths: ReachabilityInput['entryPointFilePaths']
): ReachabilityInput {
    return {
        bundleName: 'package',
        files,
        entryPointFilePaths,
        classifySideEffects: reportNoSideEffects,
        trace: undefined
    };
}

suite('reachability', function () {
    test('classifies each source once while resolving local and external bindings', function () {
        const files = [ fileBindingsFor('entry.ts', 'export const publicValue=42;const privateValue=1;') ];
        let classifications = 0;
        const index = buildReachabilityIndex({
            ...reachabilityInput(files, new Set([ 'entry.ts' ])),
            classifySideEffects(source) {
                classifications += 1;
                return reportNoSideEffects(source);
            }
        });
        assert.deepStrictEqual(index.localReachable, new Set([ 'entry.ts::publicValue' ]));
        const expanded = index.resolveWith(externalSeedsStartingWith('entry.ts::privateValue'));
        assert.deepStrictEqual(expanded.bindings, new Set([ 'entry.ts::publicValue', 'entry.ts::privateValue' ]));
        assert.deepStrictEqual(expanded.exports.get('entry.ts'), new Set([ 'publicValue' ]));
        assert.strictEqual(classifications, 1);
    });

    suite('entry-point and local binding reachability', function () {
        test('keeps every exported entry-point binding reachable', function () {
            const files = [ fileBindingsFor('entry.ts', 'export function pub() {}\nexport class Pub {}') ];
            const index = buildReachabilityIndex(reachabilityInput(files, new Set([ 'entry.ts' ])));

            assert.ok(index.localReachable.has(bindingIdentifier('entry.ts', 'pub')));
            assert.ok(index.localReachable.has(bindingIdentifier('entry.ts', 'Pub')));
        });

        test('does not keep an unexported and unused helper reachable', function () {
            const files = [ fileBindingsFor('entry.ts', 'function helper() {}\nexport function pub() { return 1; }') ];
            const index = buildReachabilityIndex(reachabilityInput(files, new Set([ 'entry.ts' ])));

            assert.strictEqual(index.localReachable.has(bindingIdentifier('entry.ts', 'helper')), false);
        });

        test('keeps an unexported helper reachable when an exported binding references it', function () {
            const files = [
                fileBindingsFor(
                    'entry.ts',
                    'function helper() { return 1; }\nexport function pub() { return helper(); }'
                )
            ];
            const index = buildReachabilityIndex(reachabilityInput(files, new Set([ 'entry.ts' ])));

            assert.ok(index.localReachable.has(bindingIdentifier('entry.ts', 'helper')));
        });

        test('keeps the types of every overload of an exported function reachable', function () {
            const files = multiFileBindingsFor([
                { filePath: 'entry.d.ts', content: 'export { read } from "./declarations.d.ts";' },
                {
                    filePath: 'declarations.d.ts',
                    content:
                        'type Text = string;\ntype Amount = number;\nexport declare function read(value: Text): void;\nexport declare function read(value: Amount): void;\nexport {};'
                }
            ]);
            const index = buildReachabilityIndex(reachabilityInput(files, new Set([ 'entry.d.ts' ])));

            assert.deepStrictEqual(
                index.localReachable,
                new Set([ 'declarations.d.ts::read', 'declarations.d.ts::Text', 'declarations.d.ts::Amount' ])
            );
        });

        test('keeps the types of every declaration of a merged interface reachable', function () {
            const files = multiFileBindingsFor([
                { filePath: 'entry.d.ts', content: 'export { Entry } from "./declarations.d.ts";' },
                {
                    filePath: 'declarations.d.ts',
                    content:
                        'type Text = string;\ntype Amount = number;\nexport interface Entry { text: Text; }\nexport interface Entry { amount: Amount; }\nexport {};'
                }
            ]);
            const index = buildReachabilityIndex(reachabilityInput(files, new Set([ 'entry.d.ts' ])));

            assert.deepStrictEqual(
                index.localReachable,
                new Set([ 'declarations.d.ts::Entry', 'declarations.d.ts::Text', 'declarations.d.ts::Amount' ])
            );
        });

        test('keeps the whole destructuring declarator reachable when an exported binding references one of its bindings', function () {
            const files = [
                fileBindingsFor(
                    'entry.ts',
                    'const { helper, other } = { helper() { return 1; }, other() { return 2; } };\nexport function pub() { return helper(); }'
                )
            ];
            const index = buildReachabilityIndex(reachabilityInput(files, new Set([ 'entry.ts' ])));

            assert.ok(index.localReachable.has(bindingIdentifier('entry.ts', 'helper')));
            assert.ok(index.localReachable.has(bindingIdentifier('entry.ts', 'other')));
        });

        test('keeps a destructuring initializer reachable when an exported destructured binding is live', function () {
            const files = [
                fileBindingsFor(
                    'entry.ts',
                    'function createApi() { return { publish() { return 1; } }; }\nconst api = createApi();\nexport const { publish } = api;'
                )
            ];
            const index = buildReachabilityIndex(reachabilityInput(files, new Set([ 'entry.ts' ])));

            assert.ok(index.localReachable.has(bindingIdentifier('entry.ts', 'publish')));
            assert.ok(index.localReachable.has(bindingIdentifier('entry.ts', 'api')));
            assert.ok(index.localReachable.has(bindingIdentifier('entry.ts', 'createApi')));
        });

        test('keeps shorthand property value bindings reachable when an exported object literal uses them', function () {
            const files = [
                fileBindingsFor(
                    'entry.ts',
                    'const globalSchema = 1;\nconst perPackageSchema = 2;\nfunction run() { return 3; }\nexport const rule = { globalSchema, perPackageSchema, run };'
                )
            ];
            const index = buildReachabilityIndex(reachabilityInput(files, new Set([ 'entry.ts' ])));

            assert.ok(index.localReachable.has(bindingIdentifier('entry.ts', 'rule')));
            assert.ok(index.localReachable.has(bindingIdentifier('entry.ts', 'globalSchema')));
            assert.ok(index.localReachable.has(bindingIdentifier('entry.ts', 'perPackageSchema')));
            assert.ok(index.localReachable.has(bindingIdentifier('entry.ts', 'run')));
        });

        test('ignores shorthand properties whose value symbol cannot be resolved', function () {
            const files = [ fileBindingsFor('entry.ts', 'export const rule = { missing };') ];
            const index = buildReachabilityIndex(reachabilityInput(files, new Set([ 'entry.ts' ])));

            assert.ok(index.localReachable.has(bindingIdentifier('entry.ts', 'rule')));
            assert.strictEqual(index.localReachable.has(bindingIdentifier('entry.ts', 'missing')), false);
        });

        test('keeps cross-file imports reachable when an entry-point uses them', function () {
            const files = multiFileBindingsFor([
                {
                    filePath: 'entry.ts',
                    content: 'import { used } from "./helpers.ts";\nexport function pub() { return used(); }'
                },
                {
                    filePath: 'helpers.ts',
                    content: 'export function used() { return 1; }\nexport function unused() { return 2; }'
                }
            ]);
            const index = buildReachabilityIndex(reachabilityInput(files, new Set([ 'entry.ts' ])));

            assert.ok(index.localReachable.has(bindingIdentifier('helpers.ts', 'used')));
            assert.strictEqual(index.localReachable.has(bindingIdentifier('helpers.ts', 'unused')), false);
        });
    });

    suite('export lists and transitive references', function () {
        test('keeps a named re-export target from an entry point reachable', function () {
            const index = reachabilityForReExportTarget('export { used } from "./target.ts";');

            assertReExportTargetIsReachable(index);
        });

        test('keeps an aliased named re-export target from an entry point reachable', function () {
            const index = reachabilityForReExportTarget('export { used as renamed } from "./target.ts";');

            assertReExportTargetIsReachable(index);
            assert.strictEqual(index.localReachable.has(bindingIdentifier('entry.ts', 'renamed')), false);
        });

        test('does not keep a named re-export target from a non-entry file reachable', function () {
            const files = multiFileBindingsFor([
                {
                    filePath: 'entry.ts',
                    content: ''
                },
                {
                    filePath: 'internal.ts',
                    content: 'export { usedValue } from "./values.ts";'
                },
                {
                    filePath: 'values.ts',
                    content: 'export const usedValue = 1;'
                }
            ]);
            const index = buildReachabilityIndex(reachabilityInput(files, new Set([ 'entry.ts' ])));

            assert.strictEqual(index.localReachable.has(bindingIdentifier('values.ts', 'usedValue')), false);
        });

        test('keeps a local binding exported through an entry-point export list reachable', function () {
            const index = reachabilityForLocalValueExport('export { localValue };');

            assertLocalValueExportIsReachable(index);
        });

        test('keeps a local binding exported through an aliased entry-point export list reachable', function () {
            const index = reachabilityForLocalValueExport('export { localValue as publicValue };');

            assertLocalValueExportIsReachable(index);
            assert.strictEqual(index.localReachable.has(bindingIdentifier('entry.ts', 'publicValue')), false);
        });

        test('keeps every binding reachable that an impure top-level statement references', function () {
            const files = [ fileBindingsFor('entry.ts', 'function setup() {}\nfunction unused() {}\nsetup();') ];
            const index = buildReachabilityIndex({
                ...reachabilityInput(files, new Set([ 'entry.ts' ])),
                classifySideEffects(source) {
                    return [ {
                        statement: source.getStatementByKindOrThrow(SyntaxKind.ExpressionStatement),
                        kind: 'expression statement'
                    } ];
                }
            });

            assert.ok(index.localReachable.has(bindingIdentifier('entry.ts', 'setup')));
            assert.strictEqual(index.localReachable.has(bindingIdentifier('entry.ts', 'unused')), false);
        });

        test('preserves helpers transitively reached through internal calls', function () {
            const content = [
                'function deep() { return 1; }',
                'function middle() { return deep(); }',
                'export function top() { return middle(); }'
            ]
                .join('\n');
            const files = [ fileBindingsFor('entry.ts', content) ];
            const index = buildReachabilityIndex(reachabilityInput(files, new Set([ 'entry.ts' ])));

            assert.ok(index.localReachable.has(bindingIdentifier('entry.ts', 'deep')));
            assert.ok(index.localReachable.has(bindingIdentifier('entry.ts', 'middle')));
        });

        test('resolveWith honours external seeds passed in by callers', function () {
            const files = [ fileBindingsFor('lib.ts', 'export function used() {}\nexport function unused() {}') ];
            const index = buildReachabilityIndex(reachabilityInput(files, new Set<string>()));
            const reachable = index
                .resolveWith(externalSeedsStartingWith(bindingIdentifier('lib.ts', 'used')))
                .bindings;

            assert.ok(reachable.has(bindingIdentifier('lib.ts', 'used')));
            assert.strictEqual(reachable.has(bindingIdentifier('lib.ts', 'unused')), false);
        });
    });

    suite('external seeds and traversal state', function () {
        test('returns no reachable bindings when no entry points and no external seeds are given', function () {
            const files = [ fileBindingsFor('lib.ts', 'export function isolated() {}') ];
            const index = buildReachabilityIndex(reachabilityInput(files, new Set<string>()));

            assert.strictEqual(index.localReachable.size, 0);
        });

        test('resolveWith tolerates external seeds that do not exist in the bundle edge map', function () {
            const files = [ fileBindingsFor('lib.ts', 'export function used() {}') ];
            const index = buildReachabilityIndex(reachabilityInput(files, new Set<string>()));
            const reachable = index
                .resolveWith(externalSeedsStartingWith(bindingIdentifier('not-in-bundle.ts', 'mystery')))
                .bindings;

            assert.ok(reachable.has(bindingIdentifier('not-in-bundle.ts', 'mystery')));
            assert.strictEqual(reachable.size, 1);
        });

        test('resolveWith returns the localReachable set unchanged when given no external seeds', function () {
            const files = [ fileBindingsFor('entry.ts', 'export function pub() { return 1; }') ];
            const index = buildReachabilityIndex(reachabilityInput(files, new Set([ 'entry.ts' ])));

            assert.strictEqual(index.resolveWith(undefined).bindings, index.localReachable);
        });

        test('resolveWith preserves localReachable bindings that the external seeds do not transitively reach', function () {
            const files = [
                fileBindingsFor(
                    'entry.ts',
                    'export function pub() { return 1; }\nexport function other() { return 2; }'
                )
            ];
            const index = buildReachabilityIndex(reachabilityInput(files, new Set([ 'entry.ts' ])));
            const reachable = index
                .resolveWith(externalSeedsStartingWith(bindingIdentifier('entry.ts', 'pub')))
                .bindings;

            assert.ok(reachable.has(bindingIdentifier('entry.ts', 'pub')));
            assert.ok(reachable.has(bindingIdentifier('entry.ts', 'other')));
        });

        test('does not record any unresolved binding ids when a function references its own parameters', function () {
            const files = [ fileBindingsFor('entry.ts', 'export function pub(x: number) { return x; }') ];
            const index = buildReachabilityIndex(reachabilityInput(files, new Set([ 'entry.ts' ])));

            assert.strictEqual(index.localReachable.size, 1);
            assert.ok(index.localReachable.has(bindingIdentifier('entry.ts', 'pub')));
        });

        test('buildReachabilityIndex completes a cyclic binding graph with bounded traversal', function () {
            const files = [
                fileBindingsFor(
                    'entry.ts',
                    'function helper() { return pub(); }\nexport function pub() { return helper(); }'
                )
            ];
            const index = buildReachabilityIndex(reachabilityInput(files, new Set([ 'entry.ts' ])));

            assert.deepStrictEqual(
                Array.from(index.localReachable).toSorted(function (left, right) {
                    return left.localeCompare(right);
                }),
                [
                    'entry.ts::helper',
                    'entry.ts::pub'
                ]
            );
        });
    });
});
