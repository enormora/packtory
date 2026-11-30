import type { MainPackageManifest } from '../../configuration/package-manifest.ts';

export type ImportsField = NonNullable<MainPackageManifest['imports']>;

function matchesImportPattern(specifier: string, key: string): boolean {
    const wildcard = key.indexOf('*');
    if (wildcard === -1) {
        return false;
    }
    const prefix = key.slice(0, wildcard);
    const suffix = key.slice(wildcard + 1);
    return !suffix.includes('*') &&
        specifier.length >= key.length - 1 &&
        specifier.startsWith(prefix) &&
        specifier.endsWith(suffix);
}

type ImportEntry = readonly [string, ImportsField[string]];

export function findMatchingImportEntry(specifier: string, importsField: ImportsField): ImportEntry | undefined {
    let longestMatch: ImportEntry | undefined;
    for (const entry of Object.entries(importsField)) {
        const [ key ] = entry;
        if (key === specifier) {
            return entry;
        }
        if (matchesImportPattern(specifier, key) && (longestMatch === undefined || key.length > longestMatch[0].length)) {
            longestMatch = entry;
        }
    }
    return longestMatch;
}
