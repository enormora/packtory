import { z } from 'zod/mini';
import type { RegistrySettings } from './registry-settings.ts';
import { nonEmptyStringSchema } from './base-validations.ts';

export type VersionProviderInput = {
    readonly packageName: string;
    readonly currentVersion: string | undefined;
    readonly changedManifestFields: readonly string[] | undefined;
    readonly targetSourceFiles: readonly string[];
    readonly ignoredAttributionPaths: readonly string[];
    readonly registrySettings: RegistrySettings;
    readonly stage: boolean;
};

export type VersionProvider = (input: VersionProviderInput) => Promise<string> | string;
const pullRequestLabelsVersionSource = 'pull-request-labels';

type VersionSource = typeof pullRequestLabelsVersionSource;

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

const staticManualVersioningSettingsSchema = z.readonly(
    z.strictObject({
        automatic: z.literal(false),
        version: nonEmptyStringSchema
    })
);

const providerManualVersioningSettingsSchema = z.readonly(
    z.strictObject({
        automatic: z.literal(false),
        provideVersion: z.custom<VersionProvider>(function (value) {
            return typeof value === 'function';
        })
    })
);

const sourceManualVersioningSettingsSchema = z.readonly(
    z.strictObject({
        automatic: z.literal(false),
        source: z.literal(pullRequestLabelsVersionSource)
    })
);

export const manualVersioningSettingsSchema = z.readonly(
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
