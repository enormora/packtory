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

function numericModeIsExecutable(mode: number): boolean {
    return Number.isSafeInteger(mode) && mode === Math.abs(mode % fileModeRange) &&
        modeHasExecuteBit(mode, userExecuteBit) && modeHasExecuteBit(mode, groupExecuteBit) &&
        modeHasExecuteBit(mode, othersExecuteBit);
}

function areAllPermissionsExecutable(permissions: PermissionObject): boolean {
    return permissions.user?.execute === true && permissions.group?.execute === true &&
        permissions.others?.execute === true;
}

function getPermissions(mode: number, convertObject: PermissionReader): PermissionObject | null {
    try {
        return convertObject(mode);
    } catch {
        return null;
    }
}

export function isExecutableFileMode(mode: number, dependencies: Partial<PermissionDependencies> = {}): boolean {
    const convertObject = dependencies.convertObject ?? null;
    if (convertObject === null) {
        return numericModeIsExecutable(mode);
    }
    const permissions = getPermissions(mode, convertObject);
    return permissions !== null && areAllPermissionsExecutable(permissions);
}
