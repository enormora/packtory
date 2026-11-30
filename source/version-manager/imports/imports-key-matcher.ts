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
    const entries = Object.entries(importsField);
    const exact = entries.find(function ([ key ]) {
        return key === specifier;
    });
    if (exact !== undefined) {
        return exact;
    }
    return entries.reduce<ImportEntry | undefined>(function (longest, entry) {
        const [ key ] = entry;
        const longestLength = longest?.[0].length ?? 0;
        return key.length > longestLength && matchesImportPattern(specifier, key) ? entry : longest;
    }, undefined);
}
