import { z } from 'zod/mini';
import { nonEmptyStringSchema } from './base-validations.ts';
import { softwareBillOfMaterialsSettingsSchema } from './software-bill-of-materials-settings.ts';

type AutomaticProvenanceShape = {
    readonly type: z.ZodMiniLiteral<'automatic'>;
};
type FileProvenanceShape = {
    readonly type: z.ZodMiniLiteral<'file'>;
    readonly path: typeof nonEmptyStringSchema;
};

const automaticProvenanceFields: AutomaticProvenanceShape = {
    type: z.literal('automatic')
};
const fileProvenanceFields: FileProvenanceShape = {
    type: z.literal('file'),
    path: nonEmptyStringSchema
};
const provenanceConfigurationVariantsSchema: z.ZodMiniDiscriminatedUnion<
    [
        z.ZodMiniObject<AutomaticProvenanceShape, z.core.$strict>,
        z.ZodMiniObject<FileProvenanceShape, z.core.$strict>
    ],
    'type'
> = z.discriminatedUnion('type', [
    z.strictObject(automaticProvenanceFields),
    z.strictObject(fileProvenanceFields)
]);
const provenanceConfigurationSchema: z.ZodMiniReadonly<typeof provenanceConfigurationVariantsSchema> = z.readonly(
    provenanceConfigurationVariantsSchema
);

type RestrictedPublishSettingsShape = {
    readonly access: z.ZodMiniLiteral<'restricted'>;
    readonly softwareBillOfMaterials: z.ZodMiniOptional<typeof softwareBillOfMaterialsSettingsSchema>;
    readonly allowScripts: z.ZodMiniOptional<z.ZodMiniBoolean<boolean>>;
};
type PublicPublishSettingsShape = {
    readonly access: z.ZodMiniLiteral<'public'>;
    readonly provenance: z.ZodMiniOptional<typeof provenanceConfigurationSchema>;
    readonly softwareBillOfMaterials: z.ZodMiniOptional<typeof softwareBillOfMaterialsSettingsSchema>;
    readonly allowScripts: z.ZodMiniOptional<z.ZodMiniBoolean<boolean>>;
};

const publicPublishSettingsFields: PublicPublishSettingsShape = {
    access: z.literal('public'),
    provenance: z.optional(provenanceConfigurationSchema),
    softwareBillOfMaterials: z.optional(softwareBillOfMaterialsSettingsSchema),
    allowScripts: z.optional(z.boolean())
};
const restrictedPublishSettingsFields: RestrictedPublishSettingsShape = {
    access: z.literal('restricted'),
    softwareBillOfMaterials: z.optional(softwareBillOfMaterialsSettingsSchema),
    allowScripts: z.optional(z.boolean())
};
const publishSettingsVariantsSchema: z.ZodMiniDiscriminatedUnion<
    [
        z.ZodMiniObject<PublicPublishSettingsShape, z.core.$strict>,
        z.ZodMiniObject<RestrictedPublishSettingsShape, z.core.$strict>
    ],
    'access'
> = z.discriminatedUnion('access', [
    z.strictObject(publicPublishSettingsFields),
    z.strictObject(restrictedPublishSettingsFields)
]);
export const publishSettingsSchema: z.ZodMiniReadonly<typeof publishSettingsVariantsSchema> = z.readonly(
    publishSettingsVariantsSchema
);

type ParsedPublishSettings = z.infer<typeof publishSettingsSchema>;

export type PublicPublishSettings = Extract<ParsedPublishSettings, { readonly access: 'public'; }>;
type RestrictedPublishSettings = Extract<ParsedPublishSettings, { readonly access: 'restricted'; }> & {
    readonly provenance?: never;
};

export type PublishSettings = PublicPublishSettings | RestrictedPublishSettings;
