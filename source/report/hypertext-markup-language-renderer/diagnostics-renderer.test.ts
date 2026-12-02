import assert from 'node:assert';
import { suite, test } from 'mocha';
import { stagedForApproval } from '../../bundle-emitter/publication-outcome.ts';
import type { PackageReport } from '../aggregator/report-types.ts';
import { renderDiagnostics, renderFailureBanner } from './diagnostics-renderer.ts';

const emptyDiagnostics: PackageReport = {
    decisions: {},
    timings: {}
};

suite('diagnostics-renderer', function () {
    test('renderDiagnostics returns an empty string when all diagnostic sections are empty', function () {
        assert.strictEqual(renderDiagnostics(emptyDiagnostics), '');
    });

    test('renderDiagnostics renders the Inputs section when inputs are present', function () {
        const hypertextMarkupLanguage = renderDiagnostics(
            {
                ...emptyDiagnostics,
                inputs: { roots: { main: 'source/index.js' }, siblingVersions: {}, sourceFileCount: 1 }
            }
        );

        assert.ok(hypertextMarkupLanguage.includes('<summary>Inputs</summary>'));
        assert.ok(hypertextMarkupLanguage.includes('&quot;sourceFileCount&quot;: 1'));
    });

    test('renderDiagnostics renders the Decisions section when decisions are populated', function () {
        const hypertextMarkupLanguage = renderDiagnostics(
            {
                ...emptyDiagnostics,
                decisions: { linker: { rewrites: [] } }
            }
        );

        assert.ok(hypertextMarkupLanguage.includes('<summary>Decisions</summary>'));
    });

    test('renderDiagnostics renders the Outputs section when outputs are present', function () {
        const hypertextMarkupLanguage = renderDiagnostics(
            {
                ...emptyDiagnostics,
                outputs: { tarball: { entries: [], totalBytes: 0 } }
            }
        );

        assert.ok(hypertextMarkupLanguage.includes('<summary>Outputs</summary>'));
    });

    test('renderDiagnostics renders the Publication section when publication is present', function () {
        const hypertextMarkupLanguage = renderDiagnostics(
            {
                ...emptyDiagnostics,
                publication: stagedForApproval('stage-123')
            }
        );

        assert.ok(hypertextMarkupLanguage.includes('<summary>Publication</summary>'));
    });

    test('renderDiagnostics renders the Timings section when timings are populated', function () {
        const hypertextMarkupLanguage = renderDiagnostics(
            { ...emptyDiagnostics, timings: { publish: 5 } }
        );

        assert.ok(hypertextMarkupLanguage.includes('<summary>Timings (ms)</summary>'));
    });

    test('renderDiagnostics renders the Failure section when a failure is recorded', function () {
        const hypertextMarkupLanguage = renderDiagnostics(
            {
                ...emptyDiagnostics,
                failure: { stage: 'publish', message: 'boom' }
            }
        );

        assert.ok(hypertextMarkupLanguage.includes('<summary>Failure</summary>'));
    });

    test('renderFailureBanner returns an empty string when the package has no failure', function () {
        const hypertextMarkupLanguage = renderFailureBanner(undefined);

        assert.strictEqual(hypertextMarkupLanguage, '');
    });

    test('renderFailureBanner renders the failure stage and message with HTML escaping', function () {
        const hypertextMarkupLanguage = renderFailureBanner({ stage: 'publish', message: 'boom <oops>' });

        assert.ok(hypertextMarkupLanguage.includes('Failed in stage <strong>publish</strong>'));
        assert.ok(hypertextMarkupLanguage.includes('boom &lt;oops&gt;'));
    });
});
