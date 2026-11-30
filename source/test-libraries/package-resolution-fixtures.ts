import type { Analysis, CheckResult, Problem } from '@arethetypeswrong/core';

function analyzedEntrypoint(name: string): Analysis['entrypoints'][string] {
    return {
        subpath: name,
        resolutions: {
            node10: { name, resolutionKind: 'node10' },
            'node16-cjs': { name, resolutionKind: 'node16-cjs' },
            'node16-esm': { name, resolutionKind: 'node16-esm' },
            bundler: { name, resolutionKind: 'bundler' }
        },
        hasTypes: true,
        isWildcard: false
    };
}

export const untypedPackageResolution: Extract<CheckResult, { readonly types: false; }> = {
    packageName: 'package',
    packageVersion: '0.0.0',
    types: false
};

export function analyzedPackageResolution(
    packageName: string,
    entrypoints: readonly string[],
    problems: readonly Problem[]
): Analysis {
    return {
        packageName,
        packageVersion: '0.0.0',
        buildTools: {},
        types: { kind: 'included' },
        entrypoints: Object.fromEntries(entrypoints.map(function (entrypoint) {
            return [ entrypoint, analyzedEntrypoint(entrypoint) ];
        })),
        programInfo: { node10: {}, node16: {}, bundler: {} },
        problems: Array.from(problems)
    };
}
