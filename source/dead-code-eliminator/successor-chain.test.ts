import assert from 'node:assert';
import { suite, test } from 'mocha';
import { constant, identity } from 'remeda';
import { followChain } from './successor-chain.ts';

suite('successor chain', function () {
    test('yields nothing without a first item', function () {
        const chain = followChain<string, string>(undefined, { identityOf: identity(), successorOf: constant('next') });
        assert.deepStrictEqual(Array.from(chain), []);
    });

    test('yields every item until one has no successor', function () {
        const chain = followChain(1, {
            identityOf: identity(),
            successorOf(item) {
                return item < 4 ? item + 1 : undefined;
            }
        });
        assert.deepStrictEqual(Array.from(chain), [ 1, 2, 3, 4 ]);
    });

    test('ends before an item whose identity was already followed', function () {
        const chain = followChain(
            { site: 'first', step: 1 },
            {
                identityOf(item) {
                    return item.site;
                },
                successorOf(item) {
                    return { site: item.step === 2 ? 'first' : 'second', step: item.step + 1 };
                }
            }
        );
        assert.deepStrictEqual(Array.from(chain), [ { site: 'first', step: 1 }, { site: 'second', step: 2 } ]);
    });

    test('looks for a successor only when the next item is requested', function () {
        const [ first ] = followChain('first', {
            identityOf: identity(),
            successorOf() {
                assert.fail('Expected the successor to be left alone');
            }
        });
        assert.strictEqual(first, 'first');
    });
});
