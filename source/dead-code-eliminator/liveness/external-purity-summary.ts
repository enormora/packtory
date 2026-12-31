import type {
    Project,
    SourceFile
} from 'ts-morph';
import { moduleResolverOf } from '../evaluation/package-resolution.ts';
import type { ImportedExpressionOrigin } from '../evaluation/abstract-value.ts';
import { callResultPath } from '../imported-expression-origin.ts';
import {
    isNamedExportPath,
    type RequestedExportPath,
    type ExportEntry,
    type ExternalPuritySummary
} from './reexport-purity.ts';
import type { ExportPurity } from './object-export-purity.ts';
import { inspectExports } from './module-export-inspection.ts';

function isProjectSummaryStore(value: unknown): value is Map<string, ExternalPuritySummary> {
    return value instanceof Map;
}

function projectSummaryCache(project: Project): Map<string, ExternalPuritySummary> {
    const stored: unknown = Reflect.get(project, projectSummaryCache.name);
    const cache = isProjectSummaryStore(stored) ? stored : new Map<string, ExternalPuritySummary>();
    Reflect.set(project, projectSummaryCache.name, cache);
    return cache;
}

function buildExternalPuritySummary(sourceFile: SourceFile, requestedPath: RequestedExportPath): ExternalPuritySummary {
    const cache = projectSummaryCache(sourceFile.getProject());
    const cacheKey = JSON.stringify([ sourceFile.getFilePath(), requestedPath ]);
    const cached = cache.get(cacheKey);
    if (cached !== undefined) {
        return cached;
    }
    const exportPurities = new Map<string, ExportEntry>();
    const summary: ExternalPuritySummary = { exports: exportPurities };
    cache.set(cacheKey, summary);
    inspectExports(sourceFile, requestedPath, {
        set(path, purity) {
            exportPurities.set(JSON.stringify(path), { path, purity });
        }
    }, buildExternalPuritySummary);
    return summary;
}

function exportKey(origin: ImportedExpressionOrigin): string {
    return JSON.stringify(origin.path);
}

export function exportPurityForOrigin(
    origin: ImportedExpressionOrigin,
    containingSourceFile: SourceFile
): ExportPurity {
    const sourceFile = moduleResolverOf(containingSourceFile)(origin.from, containingSourceFile);
    if (sourceFile === undefined || !isNamedExportPath(origin.path)) {
        return 'unknown';
    }
    return buildExternalPuritySummary(sourceFile, origin.path).exports.get(exportKey(origin))?.purity ?? 'unknown';
}

export function exportHasPureObjectReturnForOrigin(
    origin: ImportedExpressionOrigin,
    containingSourceFile: SourceFile
): boolean {
    const sourceFile = moduleResolverOf(containingSourceFile)(origin.from, containingSourceFile);
    if (sourceFile === undefined || !isNamedExportPath(origin.path)) {
        return false;
    }
    const requestedPath = callResultPath(origin.path);
    return buildExternalPuritySummary(sourceFile, requestedPath).exports.get(JSON.stringify(requestedPath))?.purity ===
        'pure-object';
}
