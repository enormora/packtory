import { z } from 'zod/mini';
import { nonEmptyStringSchema } from '../../configuration/base-validations.ts';

type GitHubActionsWorkflowDispatchShape = {
    readonly trigger: z.ZodMiniLiteral<'workflow-dispatch'>;
    readonly workflowFile: typeof nonEmptyStringSchema;
    readonly requiredStatusContexts: z.ZodMiniReadonly<
        z.ZodMiniTuple<readonly [typeof nonEmptyStringSchema], typeof nonEmptyStringSchema>
    >;
    readonly deleteActionRequiredPullRequestRuns: z.ZodMiniOptional<z.ZodMiniBoolean<boolean>>;
};

const githubActionsWorkflowDispatchFields: GitHubActionsWorkflowDispatchShape = {
    trigger: z.literal('workflow-dispatch'),
    workflowFile: nonEmptyStringSchema,
    requiredStatusContexts: z.readonly(z.tuple([ nonEmptyStringSchema ], nonEmptyStringSchema)),
    deleteActionRequiredPullRequestRuns: z.optional(z.boolean())
};
const githubActionsWorkflowDispatchSchema: z.ZodMiniReadonly<
    z.ZodMiniObject<GitHubActionsWorkflowDispatchShape, z.core.$strict>
> = z.readonly(
    z.strictObject(githubActionsWorkflowDispatchFields)
);

type ReleasePullRequestSettingsShape = {
    readonly automationAuthor: z.ZodMiniOptional<typeof nonEmptyStringSchema>;
    readonly body: z.ZodMiniOptional<typeof nonEmptyStringSchema>;
    readonly branch: z.ZodMiniOptional<typeof nonEmptyStringSchema>;
    readonly commitSubject: z.ZodMiniOptional<typeof nonEmptyStringSchema>;
    readonly defaultBranch: z.ZodMiniOptional<typeof nonEmptyStringSchema>;
    readonly githubActionsContinuousIntegration: z.ZodMiniOptional<typeof githubActionsWorkflowDispatchSchema>;
    readonly label: z.ZodMiniOptional<typeof nonEmptyStringSchema>;
    readonly title: z.ZodMiniOptional<typeof nonEmptyStringSchema>;
};

export const releasePullRequestSettingsSchema: z.ZodMiniReadonly<
    z.ZodMiniObject<ReleasePullRequestSettingsShape, z.core.$strict>
> = z.readonly(
    z.strictObject({
        automationAuthor: z.optional(nonEmptyStringSchema),
        body: z.optional(nonEmptyStringSchema),
        branch: z.optional(nonEmptyStringSchema),
        commitSubject: z.optional(nonEmptyStringSchema),
        defaultBranch: z.optional(nonEmptyStringSchema),
        githubActionsContinuousIntegration: z.optional(githubActionsWorkflowDispatchSchema),
        label: z.optional(nonEmptyStringSchema),
        title: z.optional(nonEmptyStringSchema)
    })
);

export type ReleasePullRequestSettings = z.infer<typeof releasePullRequestSettingsSchema>;
