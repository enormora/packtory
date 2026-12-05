import assert from 'node:assert';
import { suite, test } from 'mocha';
import type { PermissionObject } from 'unix-permissions';
import { isExecutableFileMode } from './permissions.ts';

suite('permissions', function () {
    suite('mode bits', function () {
        test('returns false when the given mode is invalid', function () {
            const result = isExecutableFileMode(-1);
            assert.strictEqual(result, false);
        });

        test('returns false when the given mode is not executable at all', function () {
            const result = isExecutableFileMode(420);
            assert.strictEqual(result, false);
        });

        test('returns false when the given mode is only executable for the user', function () {
            const result = isExecutableFileMode(484);
            assert.strictEqual(result, false);
        });

        test('returns false when the given mode is only executable for the group', function () {
            const result = isExecutableFileMode(428);
            assert.strictEqual(result, false);
        });

        test('returns false when the given mode is only executable for others', function () {
            const result = isExecutableFileMode(421);
            assert.strictEqual(result, false);
        });

        test('returns false when the given mode is only executable for group and others', function () {
            const result = isExecutableFileMode(429);
            assert.strictEqual(result, false);
        });

        test('returns false when the given mode is only executable for user and others', function () {
            const result = isExecutableFileMode(485);
            assert.strictEqual(result, false);
        });

        test('returns false when the given mode is only executable for user and group', function () {
            const result = isExecutableFileMode(492);
            assert.strictEqual(result, false);
        });

        test('returns true when the given mode is executable for all user, group and others', function () {
            const result = isExecutableFileMode(493);
            assert.strictEqual(result, true);
        });

        test('returns true when the given mode is executable for all user, group and others, ignoring other permissions', function () {
            const result = isExecutableFileMode(459);
            assert.strictEqual(result, true);
        });
    });

    test('accepts the largest file mode and rejects values outside the mode range', function () {
        assert.strictEqual(isExecutableFileMode(0o17_7777), true);
        assert.strictEqual(isExecutableFileMode(0o20_0111), false);
        assert.strictEqual(isExecutableFileMode(0o111 + 0.5), false);
    });

    const executable = { execute: true } as const;
    const cases: readonly (readonly [string, PermissionObject, boolean])[] = [
        [ 'all classes executable', { user: executable, group: executable, others: executable }, true ],
        [ 'user missing', { group: executable, others: executable }, false ],
        [ 'group missing', { user: executable, others: executable }, false ],
        [ 'others missing', { user: executable, group: executable }, false ]
    ];
    for (const [ description, permissions, expected ] of cases) {
        test(`uses converted permissions when ${description}`, function () {
            const result = isExecutableFileMode(0, {
                convertObject() {
                    return permissions;
                }
            });
            assert.strictEqual(result, expected);
        });
    }

    test('returns false when the permission reader rejects the mode', function () {
        const result = isExecutableFileMode(493, {
            convertObject() {
                throw new Error('Rejected file mode');
            }
        });
        assert.strictEqual(result, false);
    });
});
