import { z } from 'zod/mini';
import { nonEmptyStringSchema } from './base-validations.ts';

const trustedImportNames = z.readonly(z.array(nonEmptyStringSchema));
const pureImportTrustFields = { from: nonEmptyStringSchema, imports: z.optional(trustedImportNames) };
const pureImportTrustSchema = z.readonly(z.strictObject(pureImportTrustFields));

export type PureImportTrust = z.infer<typeof pureImportTrustSchema>;

const trustedImports = z.readonly(z.array(pureImportTrustSchema));
const deadCodeEliminationSettingsFields = { enabled: z.boolean(), pureImports: z.optional(trustedImports) };
export const deadCodeEliminationSettingsSchema = z.readonly(z.strictObject(deadCodeEliminationSettingsFields));

export type DeadCodeEliminationSettings = z.infer<typeof deadCodeEliminationSettingsSchema>;

export function resolveDeadCodeEliminationSettings(
    packageSettings: DeadCodeEliminationSettings | undefined,
    commonSettings: DeadCodeEliminationSettings | undefined
): DeadCodeEliminationSettings | undefined {
    const selectedSettings = packageSettings ?? commonSettings;
    if (selectedSettings === undefined) {
        return undefined;
    }

    return {
        enabled: selectedSettings.enabled,
        pureImports: packageSettings?.pureImports ?? commonSettings?.pureImports
    };
}
