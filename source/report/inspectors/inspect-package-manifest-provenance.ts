import type { AdditionalPackageManifestAttributes, MainPackageManifest } from '../../configuration/package-manifest.ts';
import type { FieldProvenance } from '../../progress/progress-broadcaster.ts';
import type { PublishedPackageManifest } from '../../published-package/published-package.ts';

export function inspectPackageManifestProvenance(
    assembled: PublishedPackageManifest,
    mainPackageManifest: MainPackageManifest,
    additionalAttributes: AdditionalPackageManifestAttributes | undefined
): Readonly<Record<string, FieldProvenance>> {
    const result: Record<string, FieldProvenance> = {};
    for (const key of Object.keys(assembled)) {
        if (additionalAttributes !== undefined && Object.hasOwn(additionalAttributes, key)) {
            result[key] = { source: 'additionalAttributes' };
        } else if (Object.hasOwn(mainPackageManifest, key)) {
            result[key] = { source: 'mainPackageManifest' };
        } else {
            result[key] = { source: 'derived' };
        }
    }
    return result;
}
