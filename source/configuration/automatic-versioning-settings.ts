import { z } from 'zod/mini';
import { nonEmptyStringSchema } from './base-validations.ts';

type AutomaticVersioningSettingsShape = {
    readonly automatic: z.ZodMiniLiteral<true>;
    readonly minimumVersion: z.ZodMiniOptional<typeof nonEmptyStringSchema>;
};

export const automaticVersioningSettingsSchema: z.ZodMiniReadonly<
    z.ZodMiniObject<AutomaticVersioningSettingsShape, z.core.$strict>
> = z.readonly(
    z.strictObject({
        automatic: z.literal(true),
        minimumVersion: z.optional(nonEmptyStringSchema)
    })
);
