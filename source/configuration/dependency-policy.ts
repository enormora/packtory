import { z } from 'zod/mini';
import { nonEmptyStringSchema } from './base-validations.ts';

type DependencyPolicyShape = {
    readonly allowMutableSpecifiers: z.ZodMiniOptional<
        z.ZodMiniReadonly<z.ZodMiniArray<typeof nonEmptyStringSchema>>
    >;
};

const dependencyPolicyFields: DependencyPolicyShape = {
    allowMutableSpecifiers: z.optional(z.readonly(z.array(nonEmptyStringSchema)))
};
export const dependencyPolicySchema: z.ZodMiniReadonly<z.ZodMiniObject<DependencyPolicyShape, z.core.$strict>> =
    z.readonly(
        z.strictObject(dependencyPolicyFields)
    );

export type DependencyPolicy = z.infer<typeof dependencyPolicySchema>;
