import assert from 'node:assert';
import { suite, test } from 'mocha';
import {
    formatTerminalFailure,
    formatTerminalFailureTrace,
    formatTerminalErrorBullet,
    formatTerminalErrorTraceBullet
} from './terminal-error-chain.ts';

function createCauseChain(errorCount: number): Error {
    let error = new Error(`failure ${errorCount - 1}`);
    for (let index = errorCount - 2; index >= 0; index -= 1) {
        error = new Error(`failure ${index}`, { cause: error });
    }

    return error;
}

suite('terminal-error-chain', function () {
    suite('failure normalization', function () {
        test('formats failures thrown as primitive values', function () {
            assert.strictEqual(formatTerminalFailure('failed'), 'failed');
            assert.strictEqual(formatTerminalFailure(null), 'null');
        });

        test('includes a stack trace for failures thrown as primitive values', function () {
            assert.match(formatTerminalFailureTrace('failed'), /^failed\n {2}Stack trace: Error: failed\n {8}at /u);
        });
    });

    suite('formatting', function () {
        test('formats a plain error message', function () {
            assert.strictEqual(formatTerminalErrorBullet(new Error('failed')), '- failed');
        });

        test('formats one cause level', function () {
            const error = new Error('failed', { cause: new Error('inner failure') });

            assert.strictEqual(formatTerminalErrorBullet(error), '- failed\n  Caused by: inner failure');
        });

        test('formats recursive cause messages', function () {
            const error = new Error('failed', {
                cause: new Error('middle failure', { cause: new Error('inner failure') })
            });

            assert.strictEqual(
                formatTerminalErrorBullet(error),
                '- failed\n  Caused by: middle failure\n    Caused by: inner failure'
            );
        });

        test('formats error-like causes', function () {
            const error = new Error('failed', { cause: { message: 'library failure' } });

            assert.strictEqual(formatTerminalErrorBullet(error), '- failed\n  Caused by: library failure');
        });

        test('indents multiline messages under the same failure', function () {
            const error = new Error('failed\nwith details', {
                cause: new Error('inner failure\nwith inner details')
            });

            assert.strictEqual(
                formatTerminalErrorBullet(error),
                '- failed\n  with details\n  Caused by: inner failure\n    with inner details'
            );
        });

        test('formats stack traces for the error and recursive causes', function () {
            const error = new Error('failed', { cause: new Error('inner failure') });

            const message = formatTerminalErrorTraceBullet(error);

            assert.match(message, /^- failed\n {2}Caused by: inner failure/u);
            assert.match(message, /Stack trace: Error: failed\n {8}at /u);
            assert.match(message, /Caused by stack trace: Error: inner failure\n {8}at /u);
        });

        test('omits trace sections for error-like values without stack strings', function () {
            const error: Error = { name: 'Error', message: 'failed', cause: { message: 'inner failure', stack: 42 } };

            const message = formatTerminalErrorTraceBullet(error);

            assert.strictEqual(message, '- failed\n  Caused by: inner failure');
        });

        test('ignores stack-only causes without messages', function () {
            const error = new Error('failed', { cause: { stack: 'hidden stack' } });

            const message = formatTerminalErrorTraceBullet(error);

            assert.ok(!message.includes('hidden stack'));
        });

        test('formats non-bulleted stack traces without a prefix', function () {
            const message = formatTerminalFailureTrace(new Error('failed'));

            assert.match(message, /^failed\n {2}Stack trace: Error: failed/u);
        });
    });

    suite('ignored causes', function () {
        test('lists every message of an aggregated cause', function () {
            const cause = new AggregateError([
                new Error('connect ECONNREFUSED ::1:443'),
                new Error('connect ECONNREFUSED 127.0.0.1:443')
            ], 'removed below');
            Reflect.deleteProperty(cause, 'message');
            const error = new Error('fetch failed', { cause });

            assert.strictEqual(
                formatTerminalErrorBullet(error),
                '- fetch failed\n  Caused by: connect ECONNREFUSED ::1:443\n    connect ECONNREFUSED 127.0.0.1:443'
            );
        });

        test('keeps the own message of an aggregated failure', function () {
            const failure = new AggregateError([ new Error('first'), 'second' ], 'all failed');

            assert.strictEqual(formatTerminalFailure(failure), 'all failed\n  first\n  second');
        });

        test('ignores causes without a message', function () {
            const error = new Error('failed', { cause: { reason: 'hidden' } });

            assert.strictEqual(formatTerminalErrorBullet(error), '- failed');
        });

        test('ignores null causes', function () {
            const error = new Error('failed', { cause: null });

            assert.strictEqual(formatTerminalErrorBullet(error), '- failed');
        });

        test('ignores causes with non-string messages', function () {
            const error = new Error('failed', { cause: { message: 42 } });

            assert.strictEqual(formatTerminalErrorBullet(error), '- failed');
        });
    });

    suite('depth limits', function () {
        test('stops at circular cause chains', function () {
            const error = new Error('failed');
            Object.defineProperty(error, 'cause', { value: error });

            assert.strictEqual(formatTerminalErrorBullet(error), '- failed');
        });

        test('stops at two-node circular cause chains', function () {
            const error = new Error('failed');
            const cause = new Error('inner failure');
            Object.defineProperty(error, 'cause', { value: cause });
            Object.defineProperty(cause, 'cause', { value: error });

            assert.strictEqual(formatTerminalErrorBullet(error), '- failed\n  Caused by: inner failure');
        });

        test('stops after the maximum cause depth', function () {
            const message = formatTerminalErrorBullet(createCauseChain(102));
            const causeMatches = message.match(/Caused by:/gu);

            assert.strictEqual(causeMatches === null ? 0 : causeMatches.length, 100);
            assert.ok(message.includes('failure 100'));
            assert.ok(!message.includes('failure 101'));
        });
    });
});
