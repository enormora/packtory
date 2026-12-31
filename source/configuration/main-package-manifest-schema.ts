import { z } from 'zod/mini';

const stringRecordSchema = z.readonly(z.record(z.string(), z.string()));
const optionalStringRecordSchema = z.optional(stringRecordSchema);
const importsMapSchema = z.readonly(z.record(z.string(), z.json()));
const optionalImportsSchema = z.optional(importsMapSchema);

type MainPackageManifestShape = {
    readonly type: z.ZodMiniLiteral<'module'>;
    readonly dependencies: typeof optionalStringRecordSchema;
    readonly devDependencies: typeof optionalStringRecordSchema;
    readonly peerDependencies: typeof optionalStringRecordSchema;
    readonly imports: typeof optionalImportsSchema;
};

export const mainPackageManifestSchema: z.ZodMiniReadonly<
    z.ZodMiniObject<MainPackageManifestShape>
> = z.readonly(
    z.object({
        type: z.literal('module'),
        dependencies: optionalStringRecordSchema,
        devDependencies: optionalStringRecordSchema,
        peerDependencies: optionalStringRecordSchema,
        imports: optionalImportsSchema
    })
);
