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

function isPublicExportPath(exportPath: string): boolean {
    return exportPath === '.' || exportPath.startsWith('./');
}

function runtimeStringTarget(target: unknown): string | undefined {
    if (typeof target !== 'string') {
        return undefined;
    }
    const normalizedTarget = normalizeArtifactPath(stripLeadingDotSlash(target));
    return isRuntimeCodeTargetPath(normalizedTarget) ? normalizedTarget : undefined;
}

function runtimeTargetFromExportValue(exportValue: unknown): string | undefined {
    if (typeof exportValue === 'string') {
        return runtimeStringTarget(exportValue);
    }
    return isRecord(exportValue)
        ? runtimeStringTarget(exportValue.import) ?? runtimeStringTarget(exportValue.default)
        : undefined;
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
                    specifier: exportPath === '.' ? packageName : `${packageName}/${stripLeadingDotSlash(exportPath)}`,
                    targetFilePath: normalizeArtifactPath(targetFilePath)
                }
            ];
    });
}

export function runtimeExportsFromExportsField(
    packageName: string,
    exportsField: unknown
): readonly RuntimeExportTarget[] {
    if (isRecord(exportsField) && Object.keys(exportsField).some(isPublicExportPath)) {
        return runtimeExportsFromExportMap(packageName, exportsField);
    }
    const target = runtimeTargetFromExportValue(exportsField);
    if (target === undefined) {
        return [];
    }
    const targetFilePath = typeof exportsField === 'string' ? target : normalizeArtifactPath(target);
    return [ { specifier: packageName, targetFilePath } ];
}

export function executableTargetsFromExecutableField(
    packageName: string,
    executableField: ExecutableField | undefined
): readonly ExecutableTarget[] {
    const entries = typeof executableField === 'string'
        ? [ [ packageName, executableField ] ] as const
        : Object.entries(executableField ?? {});
    return entries.map(function ([ name, target ]) {
        return { name, targetFilePath: normalizeArtifactPath(target) };
    });
}
