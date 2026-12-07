import assert from 'node:assert';
import { suite, test } from 'mocha';
import {
    deadCodeEliminationSettingsSchema,
    resolveDeadCodeEliminationSettings
} from './dead-code-elimination-settings.ts';

suite('dead-code-elimination-settings', function () {
    test('resolveDeadCodeEliminationSettings() returns undefined when neither package nor common settings are present', function () {
        assert.strictEqual(resolveDeadCodeEliminationSettings(undefined, undefined), undefined);
    });

    test('preserves an explicit disabled setting', function () {
        assert.deepStrictEqual(resolveDeadCodeEliminationSettings({ enabled: false }, undefined), { enabled: false });
    });

    test('resolveDeadCodeEliminationSettings() prefers package settings over common settings', function () {
        assert.deepStrictEqual(
            resolveDeadCodeEliminationSettings({ enabled: false }, { enabled: true }),
            { enabled: false }
        );
    });

    test('inherits disabled common settings without package overrides', function () {
        assert.deepStrictEqual(resolveDeadCodeEliminationSettings(undefined, { enabled: false }), { enabled: false });
    });

    test('deadCodeEliminationSettingsSchema accepts the documented enabled shape', function () {
        const result = deadCodeEliminationSettingsSchema.safeParse({ enabled: true });
        assert.strictEqual(result.success, true);
    });

    for (const settings of [ { enabled: true, unknown: 1 }, { enabled: true, pureImports: [] } ]) {
        test(`deadCodeEliminationSettingsSchema rejects ${JSON.stringify(settings)}`, function () {
            assert.strictEqual(deadCodeEliminationSettingsSchema.safeParse(settings).success, false);
        });
    }
});
