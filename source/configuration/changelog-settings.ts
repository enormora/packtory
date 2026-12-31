import { z } from 'zod/mini';
import { bundleRelativePathSchema, nonEmptyStringSchema } from './base-validations.ts';

const repositoryFileOutputSchema = z.readonly(
    z.strictObject({
        kind: z.literal('repository-file'),
        path: bundleRelativePathSchema
    })
);

const packageFileOutputSchema = z.readonly(
    z.strictObject({
        kind: z.literal('package-file'),
        path: bundleRelativePathSchema
    })
);

const explicitPackageFileOutputFields = {
    kind: z.literal('package-file'),
    paths: z.readonly(z.record(nonEmptyStringSchema, bundleRelativePathSchema)).check(
        z.refine(function (value) {
            return Object.keys(value).length > 0;
        })
    )
};
const explicitPackageFileOutputSchema = z.readonly(
    z.strictObject(explicitPackageFileOutputFields)
);

const githubReleaseOutputSchema = z.readonly(
    z.strictObject({
        kind: z.literal('github-release')
    })
);

const changelogOutputSchema = z.union([
    repositoryFileOutputSchema,
    packageFileOutputSchema,
    explicitPackageFileOutputSchema,
    githubReleaseOutputSchema
]);

const labelListSchema = z.optional(z.readonly(z.array(nonEmptyStringSchema)));

const pullRequestLogVersionBumpsSchema = z.readonly(z.strictObject({
    major: labelListSchema,
    minor: labelListSchema,
    patch: labelListSchema
}));

const pullRequestLogCollapseRuleFields = {
    label: nonEmptyStringSchema,
    pattern: nonEmptyStringSchema,
    replace: nonEmptyStringSchema,
    keyGroup: z.optional(nonEmptyStringSchema),
    collapse: z.optional(z.literal('same')),
    fromGroup: z.optional(nonEmptyStringSchema),
    toGroup: z.optional(nonEmptyStringSchema),
    versionGroup: z.optional(nonEmptyStringSchema)
};
const pullRequestLogCollapseRuleSchema = z.readonly(
    z.strictObject(pullRequestLogCollapseRuleFields)
);

const pullRequestLogSettingsFields = {
    validLabels: z.optional(z.readonly(z.record(nonEmptyStringSchema, nonEmptyStringSchema))),
    ignoredLabels: labelListSchema,
    versionBumps: z.optional(pullRequestLogVersionBumpsSchema),
    dateFormat: z.optional(nonEmptyStringSchema),
    collapseRules: z.optional(z.readonly(z.array(pullRequestLogCollapseRuleSchema))),
    labelLookupIntervalMilliseconds: z.optional(z.number()),
    maximumRateLimitRetryCount: z.optional(z.number())
};
const pullRequestLogSettingsSchema = z.readonly(
    z.strictObject(pullRequestLogSettingsFields)
);

const changelogSettingsFields = {
    explicitBaseReference: z.optional(nonEmptyStringSchema),
    outputs: z.optional(z.readonly(z.tuple([ changelogOutputSchema ], changelogOutputSchema))),
    packageTagFormat: z.optional(nonEmptyStringSchema),
    pullRequestLog: z.optional(pullRequestLogSettingsSchema),
    targetScopedLabelPattern: z.optional(nonEmptyStringSchema)
};
export const changelogSettingsSchema: z.ZodMiniType<ChangelogSettings> = z.readonly(
    z.strictObject(changelogSettingsFields)
);

type SharedPackageFileOutput = {
    readonly kind: 'package-file';
    readonly path: string;
    readonly paths?: never;
};
type ExplicitPackageFileOutput = {
    readonly kind: 'package-file';
    readonly path?: never;
    readonly paths: Readonly<Record<string, string>>;
};
type RepositoryChangelogOutput = {
    readonly kind: 'repository-file';
    readonly path: string;
    readonly paths?: never;
};
type GitHubReleaseOutput = {
    readonly kind: 'github-release';
    readonly path?: never;
    readonly paths?: never;
};

type PackageFileOutput = ExplicitPackageFileOutput | SharedPackageFileOutput;
export type ChangelogOutput = GitHubReleaseOutput | PackageFileOutput | RepositoryChangelogOutput;
type PullRequestLogCollapseRuleSettings = {
    readonly label: string;
    readonly pattern: string;
    readonly replace: string;
    readonly keyGroup?: string | undefined;
    readonly collapse?: 'same' | undefined;
    readonly fromGroup?: string | undefined;
    readonly toGroup?: string | undefined;
    readonly versionGroup?: string | undefined;
};
export type ChangelogSettings = {
    readonly explicitBaseReference?: string | undefined;
    readonly outputs?: readonly [ChangelogOutput, ...(readonly ChangelogOutput[])] | undefined;
    readonly packageTagFormat?: string | undefined;
    readonly pullRequestLog?: {
        readonly validLabels?: Readonly<Record<string, string>> | undefined;
        readonly ignoredLabels?: readonly string[] | undefined;
        readonly versionBumps?: {
            readonly major?: readonly string[] | undefined;
            readonly minor?: readonly string[] | undefined;
            readonly patch?: readonly string[] | undefined;
        } | undefined;
        readonly dateFormat?: string | undefined;
        readonly collapseRules?: readonly PullRequestLogCollapseRuleSettings[] | undefined;
        readonly labelLookupIntervalMilliseconds?: number | undefined;
        readonly maximumRateLimitRetryCount?: number | undefined;
    } | undefined;
    readonly targetScopedLabelPattern?: string | undefined;
};
type PackagePathConfiguration = {
    readonly name: string;
    readonly sourcesFolder: string;
};

export type ChangelogConfiguration = {
    readonly changelog?: ChangelogSettings | undefined;
    readonly packages: readonly PackagePathConfiguration[];
};
