import assert from 'node:assert';
import { suite, test } from 'mocha';
import { Result } from 'true-myth';
import type { Packtory, BuildReport } from '../../packtory/packtory-results.ts';
import { createFakeFileManager } from '../../test-libraries/fake-file-manager.ts';
import { createEmptyReport, writeReports } from './report-persistence.ts';

type PublishResult = Readonly<Awaited<ReturnType<Packtory['buildAndPublishAll']>>['result']>;

const emptyResult: PublishResult = Result.err({ type: 'configuration', issues: [ 'Invalid configuration' ] });
const emptyReport: BuildReport = {
    schemaVersion: 1,
    generatedAt: '2026-01-01T00:00:00.000Z',
    packages: {},
    aggregate: { crossBundleLinks: [] }
};

suite('report-persistence', function () {
    test('createEmptyReport returns a schema-version-1 report with no packages or aggregate links', function () {
        const report = createEmptyReport();

        assert.partialDeepStrictEqual(report, {
            schemaVersion: 1,
            packages: {},
            aggregate: { crossBundleLinks: [] }
        });
    });

    test('writeReports writes nothing when the report is undefined', async function () {
        const fileManager = createFakeFileManager();

        await writeReports({
            dryRun: false,
            fileManager,
            flags: { reportJavaScriptObjectNotation: true, reportHypertextMarkupLanguage: true },
            report: undefined,
            result: emptyResult
        });

        assert.strictEqual(fileManager.getWriteFileCallCount(), 0);
    });

    test('writeReports skips both formats when both flags are disabled', async function () {
        const fileManager = createFakeFileManager();

        await writeReports({
            dryRun: false,
            fileManager,
            flags: { reportJavaScriptObjectNotation: false, reportHypertextMarkupLanguage: false },
            report: emptyReport,
            result: emptyResult
        });

        assert.strictEqual(fileManager.getWriteFileCallCount(), 0);
    });

    test('writeReports writes a JSON report when reportJavaScriptObjectNotation is enabled', async function () {
        const fileManager = createFakeFileManager();

        await writeReports({
            dryRun: false,
            fileManager,
            flags: { reportJavaScriptObjectNotation: true, reportHypertextMarkupLanguage: false },
            report: emptyReport,
            result: emptyResult
        });

        assert.strictEqual(fileManager.getWriteFileCallCount(), 1);
        const call = fileManager.getWriteFileCall(0);
        assert.strictEqual(call.filePath, 'packtory-report.json');
        assert.deepStrictEqual(JSON.parse(call.content), emptyReport);
    });
});
