import { z } from 'zod/mini';
import { nonEmptyStringSchema } from './base-validations.ts';

const pureImportTrustSchema = z.readonly(
    z.strictObject({
        from: nonEmptyStringSchema,
        imports: z.optional(z.readonly(z.array(nonEmptyStringSchema)))
    })
);

export type PureImportTrust = z.infer<typeof pureImportTrustSchema>;

export const deadCodeEliminationSettingsSchema = z.readonly(
    z.strictObject({
        enabled: z.boolean(),
        pureImports: z.optional(z.readonly(z.array(pureImportTrustSchema)))
    })
);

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
