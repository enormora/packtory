import { z } from 'zod/mini';
import { bundleRelativePathSchema, nonEmptyStringSchema } from './base-validations.ts';

type AdditionalFileDescriptionShape = {
    readonly inputFilePath: typeof nonEmptyStringSchema;
    readonly targetFilePath: typeof bundleRelativePathSchema;
};

export const additionalFileDescriptionSchema: z.ZodMiniReadonly<
    z.ZodMiniObject<AdditionalFileDescriptionShape, z.core.$strict>
> = z.readonly(
    z.strictObject({
        inputFilePath: nonEmptyStringSchema,
        targetFilePath: bundleRelativePathSchema
    })
);

export type AdditionalFileDescription = z.infer<typeof additionalFileDescriptionSchema>;
