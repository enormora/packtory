import semver from 'semver';

function validateVersion(version: string): string {
    const normalized = semver.valid(version);
    if (normalized === null) {
        throw new Error(`Registry returned an invalid version "${version}" for staged publishing`);
    }
    return normalized;
}

export function highestVersion(firstVersion: string, laterVersions: readonly string[]): string {
    let highest = validateVersion(firstVersion);

    for (const version of laterVersions) {
        const candidate = validateVersion(version);
        if (semver.gt(candidate, highest)) {
            highest = candidate;
        }
    }

    return highest;
}
