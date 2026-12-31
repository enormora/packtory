import { z } from 'zod/mini';
import type { RegistrySettings } from './registry-settings.ts';
import { nonEmptyStringSchema } from './base-validations.ts';

export type VersionProviderInput = {
    readonly packageName: string;
    readonly currentVersion: string | undefined;
    readonly targetSourceFiles: readonly string[];
    readonly ignoredAttributionPaths: readonly string[];
    readonly registrySettings: RegistrySettings;
    readonly stage: boolean;
};

export type VersionProvider = (input: VersionProviderInput) => Promise<string> | string;
type VersionSource = 'pull-request-labels';

const pullRequestLabelsVersionSource: VersionSource = 'pull-request-labels';

type StaticManualSettings = {
    readonly automatic: false;
    readonly version: string;
    readonly provideVersion?: never;
    readonly source?: never;
    readonly minimumVersion?: never;
};

type ProviderManualSettings = {
    readonly automatic: false;
    readonly provideVersion: VersionProvider;
    readonly version?: never;
    readonly source?: never;
    readonly minimumVersion?: never;
};

export type SourceManualVersioningSettings = {
    readonly automatic: false;
    readonly source: VersionSource;
    readonly version?: never;
    readonly provideVersion?: never;
    readonly minimumVersion?: never;
};

type StaticManualVersioningSettingsShape = {
    readonly automatic: z.ZodMiniLiteral<false>;
    readonly version: typeof nonEmptyStringSchema;
};
type ProviderManualVersioningSettingsShape = {
    readonly automatic: z.ZodMiniLiteral<false>;
    readonly provideVersion: z.ZodMiniCustom<VersionProvider, VersionProvider>;
};
type SourceManualVersioningSettingsShape = {
    readonly automatic: z.ZodMiniLiteral<false>;
    readonly source: z.ZodMiniLiteral<VersionSource>;
};

const staticManualVersioningSettingsSchema: z.ZodMiniReadonly<
    z.ZodMiniObject<StaticManualVersioningSettingsShape, z.core.$strict>
> = z.readonly(
    z.strictObject({
        automatic: z.literal(false),
        version: nonEmptyStringSchema
    })
);

const providerManualVersioningSettingsSchema: z.ZodMiniReadonly<
    z.ZodMiniObject<ProviderManualVersioningSettingsShape, z.core.$strict>
> = z.readonly(
    z.strictObject({
        automatic: z.literal(false),
        provideVersion: z.custom<VersionProvider>(function (value) {
            return typeof value === 'function';
        })
    })
);

const sourceManualVersioningSettingsSchema: z.ZodMiniReadonly<
    z.ZodMiniObject<SourceManualVersioningSettingsShape, z.core.$strict>
> = z.readonly(
    z.strictObject({
        automatic: z.literal(false),
        source: z.literal(pullRequestLabelsVersionSource)
    })
);

export const manualVersioningSettingsSchema: z.ZodMiniReadonly<
    z.ZodMiniUnion<
        readonly [
            typeof staticManualVersioningSettingsSchema,
            typeof providerManualVersioningSettingsSchema,
            typeof sourceManualVersioningSettingsSchema
        ]
    >
> = z.readonly(
    z.union([
        staticManualVersioningSettingsSchema,
        providerManualVersioningSettingsSchema,
        sourceManualVersioningSettingsSchema
    ])
);

export type ManualVersioningSettings = ProviderManualSettings | SourceManualVersioningSettings | StaticManualSettings;

export function validateManualVersion(version: unknown): string {
    const result = z.safeParse(nonEmptyStringSchema, version);
    if (!result.success) {
        throw new Error('Manual version provider must return a non-empty string');
    }
    return result.data;
}
