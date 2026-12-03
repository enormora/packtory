import { z } from 'zod/mini';

const deadCodeEliminationSettingsFields = { enabled: z.boolean() };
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

    return { enabled: selectedSettings.enabled };
}
