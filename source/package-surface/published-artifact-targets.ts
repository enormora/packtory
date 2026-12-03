import path from 'node:path';
import { bundleRelativePath, packageManifestFilePath } from '../common/package-layout.ts';
import { isRuntimeCodeTargetPath } from '../dead-code-eliminator/liveness/runtime-code.ts';
import type { ExecutableField } from './package-shape.ts';

export type RuntimeExportTarget = {
    readonly specifier: string;
    readonly targetFilePath: string;
};

export type ExecutableTarget = {
    readonly name: string;
    readonly targetFilePath: string;
};

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
    return typeof value === 'object' && value !== null && Object.getPrototypeOf(value) === Object.prototype;
}

export function normalizeArtifactPath(filePath: string): string {
    return path.posix.normalize(bundleRelativePath(filePath).split(path.sep).join(path.posix.sep));
}

function stripLeadingDotSlash(filePath: string): string {
    return filePath.startsWith('./') ? filePath.slice('./'.length) : filePath;
}

function exportSpecifier(packageName: string, exportPath: string): string {
    return exportPath === '.' ? packageName : `${packageName}/${stripLeadingDotSlash(exportPath)}`;
}

function isPublicExportPath(exportPath: string): boolean {
    return exportPath === '.' || exportPath.startsWith('./');
}

function isRuntimeImportTarget(target: string): boolean {
    return isRuntimeCodeTargetPath(normalizeArtifactPath(target));
}

function runtimeStringTarget(target: unknown): string | undefined {
    if (typeof target !== 'string') {
        return undefined;
    }
    const normalizedTarget = normalizeArtifactPath(stripLeadingDotSlash(target));
    return isRuntimeImportTarget(normalizedTarget) ? normalizedTarget : undefined;
}

function runtimeTargetFromConditionalExport(exportValue: Readonly<Record<string, unknown>>): string | undefined {
    return runtimeStringTarget(exportValue.import) ?? runtimeStringTarget(exportValue.default);
}

function runtimeTargetFromExportValue(exportValue: unknown): string | undefined {
    if (typeof exportValue === 'string') {
        return runtimeStringTarget(exportValue);
    }
    return isRecord(exportValue) ? runtimeTargetFromConditionalExport(exportValue) : undefined;
}

function runtimeExportsFromRootConditions(
    packageName: string,
    exportsField: Readonly<Record<string, unknown>>
): readonly RuntimeExportTarget[] {
    const rootTarget = runtimeTargetFromExportValue(exportsField);
    return rootTarget === undefined
        ? []
        : [ { specifier: packageName, targetFilePath: normalizeArtifactPath(rootTarget) } ];
}

function runtimeExportsFromExportMap(
    packageName: string,
    exportsField: Readonly<Record<string, unknown>>
): readonly RuntimeExportTarget[] {
    return Object.entries(exportsField).flatMap(function ([ exportPath, exportValue ]): readonly RuntimeExportTarget[] {
        if (!isPublicExportPath(exportPath) || exportPath === `./${packageManifestFilePath}`) {
            return [];
        }
        const targetFilePath = runtimeTargetFromExportValue(exportValue);
        return targetFilePath === undefined
            ? []
            : [
                {
                    specifier: exportSpecifier(packageName, exportPath),
                    targetFilePath: normalizeArtifactPath(targetFilePath)
                }
            ];
    });
}

export function runtimeExportsFromExportsField(
    packageName: string,
    exportsField: unknown
): readonly RuntimeExportTarget[] {
    if (typeof exportsField === 'string') {
        const targetFilePath = runtimeStringTarget(exportsField);
        return targetFilePath === undefined ? [] : [ { specifier: packageName, targetFilePath } ];
    }
    if (!isRecord(exportsField)) {
        return [];
    }
    return Object.keys(exportsField).some(isPublicExportPath)
        ? runtimeExportsFromExportMap(packageName, exportsField)
        : runtimeExportsFromRootConditions(packageName, exportsField);
}

function executableTargets(
    executableField: Exclude<ExecutableField, string> | undefined
): readonly ExecutableTarget[] {
    if (executableField === undefined) {
        return [];
    }
    return Object.entries(executableField).map(function ([ name, target ]) {
        return { name, targetFilePath: normalizeArtifactPath(target) };
    });
}

export function executableTargetsFromExecutableField(
    packageName: string,
    executableField: ExecutableField | undefined
): readonly ExecutableTarget[] {
    if (typeof executableField === 'string') {
        return [ { name: packageName, targetFilePath: normalizeArtifactPath(executableField) } ];
    }
    return executableTargets(executableField);
}
