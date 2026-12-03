import type { PermissionObject } from 'unix-permissions';

type PermissionReader = (mode: number) => PermissionObject | null;

type PermissionDependencies = {
    readonly convertObject: PermissionReader;
};

const fileModeRange = 65_536;
const bitValueCount = 2;
const userExecuteBit = 0o100;
const groupExecuteBit = 0o010;
const othersExecuteBit = 0o001;

function modeHasExecuteBit(mode: number, bit: number): boolean {
    return Math.floor(mode / bit) % bitValueCount !== 0;
}

function readFileModePermissions(mode: number): PermissionObject | null {
    if (!Number.isSafeInteger(mode) || mode !== Math.abs(mode % fileModeRange)) {
        return null;
    }

    return {
        user: { execute: modeHasExecuteBit(mode, userExecuteBit) },
        group: { execute: modeHasExecuteBit(mode, groupExecuteBit) },
        others: { execute: modeHasExecuteBit(mode, othersExecuteBit) }
    };
}

function hasExecutePermission(permission: { readonly execute?: boolean | undefined; } | undefined): boolean {
    if (permission === undefined) {
        return false;
    }

    return permission.execute === true;
}

function areAllPermissionsExecutable(permissions: PermissionObject): boolean {
    return (
        hasExecutePermission(permissions.user) &&
        hasExecutePermission(permissions.group) &&
        hasExecutePermission(permissions.others)
    );
}

function getPermissions(mode: number, convertObject: PermissionReader): PermissionObject | null {
    try {
        return convertObject(mode);
    } catch {
        return null;
    }
}

export function isExecutableFileMode(mode: number, dependencies: Partial<PermissionDependencies> = {}): boolean {
    const convertObject = dependencies.convertObject ?? readFileModePermissions;
    const permissions = getPermissions(mode, convertObject);

    if (permissions === null) {
        return false;
    }

    return areAllPermissionsExecutable(permissions);
}
