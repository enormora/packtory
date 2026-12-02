import { z } from 'zod/mini';
import { automaticVersioningSettingsSchema } from './automatic-versioning-settings.ts';
import {
    manualVersioningSettingsSchema,
    type ManualVersioningSettings,
    type SourceManualVersioningSettings
} from './manual-versioning-settings.ts';

export const versioningSettingsSchema = z.readonly(
    z.union([ automaticVersioningSettingsSchema, manualVersioningSettingsSchema ])
);

type AutomaticVersioningSettings = z.infer<typeof automaticVersioningSettingsSchema> & {
    readonly version?: never;
    readonly provideVersion?: never;
    readonly source?: never;
};

export type VersioningSettings = AutomaticVersioningSettings | ManualVersioningSettings;
export type PublishVersioningSettings = Exclude<VersioningSettings, SourceManualVersioningSettings>;
