import type { JsonValue as JavaScriptObjectNotationValue } from 'type-fest';
import type { AnalyzedBundle } from '../../dead-code-eliminator/analyzed-bundle.ts';
import type { MainPackageManifest } from '../../configuration/package-manifest.ts';
import { collectHashImportSpecifiers } from './hash-import-scanner.ts';
import { findMatchingImportEntry, type ImportsField } from './imports-key-matcher.ts';

function buildMissingImportsFieldMessage(firstSpecifier: string): string {
    return (
        `Found surviving package.json imports specifier "${firstSpecifier}" ` +
        'but mainPackageManifest.imports is not configured'
    );
}

function buildMissingImportEntryMessage(specifier: string): string {
    return (
        `Found surviving package.json imports specifier "${specifier}" ` +
        'but no matching mainPackageManifest.imports entry'
    );
}

function getConfiguredImportsOrThrow(
    mainPackageManifest: MainPackageManifest,
    firstSpecifier: string
): ImportsField {
    if (mainPackageManifest.imports !== undefined) {
        return mainPackageManifest.imports;
    }

    throw new Error(buildMissingImportsFieldMessage(firstSpecifier));
}

function collectReferencedImportsEntries(
    referencedSpecifiers: ReadonlySet<string>,
    configuredImports: ImportsField
): ImportsField {
    const importsField: Record<string, JavaScriptObjectNotationValue> = {};

    for (const specifier of referencedSpecifiers) {
        const matchingEntry = findMatchingImportEntry(specifier, configuredImports);
        if (matchingEntry === undefined) {
            throw new Error(buildMissingImportEntryMessage(specifier));
        }

        const [ matchingKey, matchingImport ] = matchingEntry;
        importsField[matchingKey] = matchingImport;
    }

    return importsField;
}

export function buildImportsField(
    bundle: Pick<AnalyzedBundle, 'contents'>,
    mainPackageManifest: MainPackageManifest
): ImportsField | undefined {
    const referencedSpecifiers = collectHashImportSpecifiers(bundle);
    const firstSpecifier = referencedSpecifiers.values().next();
    if (firstSpecifier.done === true) {
        return undefined;
    }

    const configuredImports = getConfiguredImportsOrThrow(mainPackageManifest, firstSpecifier.value);
    return collectReferencedImportsEntries(referencedSpecifiers, configuredImports);
}
