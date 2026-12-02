import assert from 'node:assert';
import { suite, test } from 'mocha';
import { command, runSafely } from 'cmd-ts';
import { getParseExitCode } from './command-parsing.ts';

suite('command-parsing', function () {
    test('getParseExitCode returns undefined when parsing succeeds', function () {
        const calls: string[] = [];
        const logged = function (message: string): void {
            calls.push(message);
        };

        assert.strictEqual(getParseExitCode(logged, { _tag: 'ok', value: undefined }), undefined);
        assert.deepStrictEqual(calls, []);
    });

    test('getParseExitCode logs the error message and returns its exit code when the parse failed', async function () {
        const calls: string[] = [];
        const logged = function (message: string): void {
            calls.push(message);
        };

        const result = await runSafely(
            command({
                name: 'packtory',
                args: {},
                handler() {
                    return undefined;
                }
            }),
            [ '--unknown-option' ]
        );
        const { _tag: type } = result;
        if (type !== 'error') {
            assert.fail('Expected parsing to fail');
        }

        const exitCode = getParseExitCode(logged, result);

        assert.strictEqual(exitCode, result.error.config.exitCode);
        assert.deepStrictEqual(calls, [ result.error.config.message ]);
    });
});
