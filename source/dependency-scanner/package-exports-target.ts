import path from 'node:path';
import type { PackageSpecifier } from './package-specifier.ts';

export type PackageManifest = {
    readonly type: string | undefined;
    readonly exports: unknown;
    readonly main: string | undefined;
};

type TargetResolver = (value: unknown) => string | undefined;

export function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function targetFromConditionArray(value: unknown, resolveTarget: TargetResolver): string | undefined {
    if (!Array.isArray(value)) {
        return undefined;
    }
    for (const entry of value) {
        const target = resolveTarget(entry);
        if (target !== undefined) {
            return target;
        }
    }
    return undefined;
}

function targetFromConditionRecord(value: unknown, resolveTarget: TargetResolver): string | undefined {
    if (!isRecord(value)) {
        return undefined;
    }
    return resolveTarget(value.import) ?? resolveTarget(value.default);
}

function targetFromCondition(value: unknown): string | undefined {
    if (typeof value === 'string') {
        return value;
    }
    return targetFromConditionArray(value, targetFromCondition) ??
        targetFromConditionRecord(value, targetFromCondition);
}

function targetFromRootExports(exportsValue: unknown): string | undefined {
    if (typeof exportsValue === 'string' || Array.isArray(exportsValue)) {
        return targetFromCondition(exportsValue);
    }
    if (!isRecord(exportsValue)) {
        return undefined;
    }
    const rootTarget = exportsValue['.'];
    return targetFromCondition(rootTarget === undefined ? exportsValue : rootTarget);
}

function targetFromSubpathExports(exportsValue: unknown, subpath: string): string | undefined {
    return isRecord(exportsValue) ? targetFromCondition(exportsValue[subpath]) : undefined;
}

function targetFromExports(exportsValue: unknown, subpath: string): string | undefined {
    return subpath === '.'
        ? targetFromRootExports(exportsValue)
        : targetFromSubpathExports(exportsValue, subpath);
}

function manifestFallbackTarget(manifest: PackageManifest): string | undefined {
    return manifest.type === 'module' ? manifest.main : undefined;
}

function targetPathInsidePackage(packageRoot: string, target: string): string | undefined {
    const resolved = path.resolve(packageRoot, target);
    return resolved.startsWith(`${path.resolve(packageRoot)}${path.sep}`) ? resolved : undefined;
}

export function runtimePackageFilePath(
    packageRoot: string,
    manifest: PackageManifest,
    specifier: PackageSpecifier
): string | undefined {
    const target = targetFromExports(manifest.exports, specifier.subpath) ?? manifestFallbackTarget(manifest);
    return target === undefined ? undefined : targetPathInsidePackage(packageRoot, target);
}
