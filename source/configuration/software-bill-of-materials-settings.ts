import { z } from 'zod/mini';

type SoftwareBillOfMaterialsSettingsShape = {
    readonly enabled: z.ZodMiniOptional<z.ZodMiniBoolean<boolean>>;
};

const softwareBillOfMaterialsSettingsFields: SoftwareBillOfMaterialsSettingsShape = {
    enabled: z.optional(z.boolean())
};
export const softwareBillOfMaterialsSettingsSchema: z.ZodMiniReadonly<
    z.ZodMiniObject<SoftwareBillOfMaterialsSettingsShape, z.core.$strict>
> = z.readonly(
    z.strictObject(softwareBillOfMaterialsSettingsFields)
);
