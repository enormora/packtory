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

export function findMatchingImportEntryKey(specifier: string, importsField: ImportsField): string | undefined {
    if (Object.hasOwn(importsField, specifier)) {
        return specifier;
    }
    return Object
        .keys(importsField)
        .toSorted(function (left, right) {
            return right.length - left.length;
        })
        .find(function (key) {
            return matchesImportPattern(specifier, key);
        });
}
