import { z } from 'zod/mini';
import { nonEmptyStringSchema } from './base-validations.ts';
import { exportKeySchema, packageInterfaceSchema } from './package-interface.ts';
import { rootSchema, scriptRootSchema } from './root.ts';

type NonEmptyListSchema<Item extends z.ZodMiniType> = Readonly<
    z.ZodMiniReadonly<z.ZodMiniTuple<readonly [Item], Item>>
>;

const specifiersSchema: NonEmptyListSchema<typeof exportKeySchema> = z.readonly(
    z.tuple([ exportKeySchema ], exportKeySchema)
);
const binNamesSchema: NonEmptyListSchema<typeof nonEmptyStringSchema> = z.readonly(
    z.tuple([ nonEmptyStringSchema ], nonEmptyStringSchema)
);

const moduleEntrySchema = z.strictObject({
    source: rootSchema,
    specifiers: specifiersSchema,
    binNames: z.optional(z.never())
});
const executableEntrySchema = z.strictObject({
    source: z.readonly(scriptRootSchema),
    specifiers: z.optional(specifiersSchema),
    binNames: binNamesSchema
});

type PublicEntrySchema = Readonly<
    z.ZodMiniReadonly<z.ZodMiniUnion<readonly [typeof moduleEntrySchema, typeof executableEntrySchema]>>
>;
const publicEntrySchema: PublicEntrySchema = z.readonly(z.union([ moduleEntrySchema, executableEntrySchema ]));

type OptionalEntryMapSchema<Value extends z.ZodMiniType> = Readonly<
    z.ZodMiniOptional<z.ZodMiniReadonly<z.ZodMiniRecord<typeof nonEmptyStringSchema, Value>>>
>;
const rootsSchema: OptionalEntryMapSchema<typeof rootSchema> = z.optional(
    z.readonly(z.record(nonEmptyStringSchema, rootSchema))
);

type PackageEntryFields = {
    readonly roots: typeof rootsSchema;
    readonly defaultModuleRoot: z.ZodMiniOptional<typeof nonEmptyStringSchema>;
    readonly packageInterface: z.ZodMiniOptional<typeof packageInterfaceSchema>;
    readonly publicEntries: OptionalEntryMapSchema<PublicEntrySchema>;
    readonly privateEntries: typeof rootsSchema;
};

export const packageEntryFields: PackageEntryFields = {
    roots: rootsSchema,
    defaultModuleRoot: z.optional(nonEmptyStringSchema),
    packageInterface: z.optional(packageInterfaceSchema),
    publicEntries: z.optional(z.readonly(z.record(nonEmptyStringSchema, publicEntrySchema))),
    privateEntries: rootsSchema
};

export type ParsedPackageEntrySettings = Readonly<z.output<z.ZodMiniObject<PackageEntryFields>>>;

export const requirePackageEntries: z.core.$ZodCheck<ParsedPackageEntrySettings> = z.check(
    function ({ value, issues }) {
        if (value.roots === undefined && value.publicEntries === undefined && value.privateEntries === undefined) {
            issues.push({ code: 'invalid_type', expected: 'record', input: undefined, path: [ 'roots' ] });
        }
    }
);

export type PackageEntrySettings = Pick<ParsedPackageEntrySettings, 'privateEntries'> & {
    readonly publicEntries: NonNullable<ParsedPackageEntrySettings['publicEntries']>;
    readonly roots?: never;
    readonly defaultModuleRoot?: never;
    readonly packageInterface?: never;
};
