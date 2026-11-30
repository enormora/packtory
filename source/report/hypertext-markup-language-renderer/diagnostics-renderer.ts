import type { PackageReport } from '../aggregator/report-types.ts';
import { escapeHypertextMarkupLanguage } from './hypertext-markup-language-escaping.ts';
import { renderCollapsibleSection } from './hypertext-markup-language-primitives.ts';

type DiagnosticSection = {
    readonly title: string;
    readonly value: unknown;
};

function hasEntries(value: Readonly<Record<string, unknown>>): boolean {
    return Object.keys(value).length > 0;
}

function sectionForDefinedValue(title: string, value: unknown): readonly DiagnosticSection[] {
    return value === undefined ? [] : [ { title, value } ];
}

function sectionForRecord(title: string, value: Readonly<Record<string, unknown>>): readonly DiagnosticSection[] {
    return hasEntries(value) ? [ { title, value } ] : [];
}

function diagnosticSections(diagnostics: PackageReport): readonly DiagnosticSection[] {
    return [
        ...sectionForDefinedValue('Inputs', diagnostics.inputs),
        ...sectionForRecord('Decisions', diagnostics.decisions),
        ...sectionForDefinedValue('Outputs', diagnostics.outputs),
        ...sectionForDefinedValue('Publication', diagnostics.publication),
        ...sectionForRecord('Timings (ms)', diagnostics.timings),
        ...sectionForDefinedValue('Failure', diagnostics.failure)
    ];
}

export function renderDiagnostics(diagnostics: PackageReport): string {
    const sections = diagnosticSections(diagnostics)
        .map(function (section) {
            return renderCollapsibleSection(section.title, section.value);
        })
        .join('');
    if (sections === '') {
        return '';
    }
    return `<section class="package-block diagnostics"><h3>Diagnostics</h3>${sections}</section>`;
}

export function renderFailureBanner(failure: PackageReport['failure']): string {
    if (failure === undefined) {
        return '';
    }
    return `<p class="failure">Failed in stage <strong>${escapeHypertextMarkupLanguage(failure.stage)}</strong>: ${
        escapeHypertextMarkupLanguage(failure.message)
    }</p>`;
}
