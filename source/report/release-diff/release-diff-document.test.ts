import assert from 'node:assert';
import { suite, test } from 'mocha';
import { Result } from 'true-myth';
import type { BuildReport, PackageReport } from '../aggregator/report-types.ts';
import type { ReleaseDiffAllResult } from '../../packtory/packtory-results.ts';
import { createPackageReleaseDiff as releaseDiffPackage } from '../../test-libraries/release-diff-fixtures.ts';
import { buildReleaseDiffDocument } from './release-diff-document.ts';

function packageReport(overrides: Partial<PackageReport> = {}): PackageReport {
    return { decisions: {}, timings: {}, ...overrides };
}

function buildReport(overrides: Partial<BuildReport> = {}): BuildReport {
    return {
        schemaVersion: 1,
        generatedAt: '2026-05-19T00:00:00.000Z',
        packages: {},
        aggregate: { crossBundleLinks: [] },
        ...overrides
    };
}

const successResult: ReleaseDiffAllResult = Result.ok([ releaseDiffPackage() ]);

suite('release-diff-document', function () {
    test('builds a document with title, mode label, and previewable flag set for a successful result', function () {
        const document = buildReleaseDiffDocument({
            report: buildReport(),
            result: successResult,
            packageName: undefined
        });
        assert.partialDeepStrictEqual(document, {
            title: 'Packtory release diff',
            modeLabel: 'vs registry latest',
            previewable: true,
            resultType: 'success'
        });
    });

    test('counts only packages with a failure (asymmetric mix to detect equality-operator inversion)', function () {
        const report = buildReport({
            packages: {
                'package-a': packageReport(),
                'package-b': packageReport(),
                'package-broken': packageReport({ failure: { stage: 'publish', message: 'kaboom' } })
            }
        });
        const document = buildReleaseDiffDocument({
            report,
            result: successResult,
            packageName: undefined
        });
        assert.strictEqual(document.summary.failedPackages, 1);
    });

    test('displays the selected package from the release diff result', function () {
        const packageDiff = releaseDiffPackage({ name: 'package-x', state: 'first-publish' });
        const document = buildReleaseDiffDocument({
            report: buildReport(),
            result: Result.ok([ releaseDiffPackage(), packageDiff ]),
            packageName: 'package-x'
        });
        assert.strictEqual(document.packages.length, 1);
        assert.strictEqual(document.packages[0], packageDiff);
    });
});
