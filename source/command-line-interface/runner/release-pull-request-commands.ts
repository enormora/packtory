import { flag, option, optional, string } from 'cmd-ts';
import type { Except } from 'type-fest';
import { defineCommand, defineCommandGroup } from '../command-definition.ts';
import {
    runReleasePullRequestHandler,
    type ReleasePullRequestHandlerDependencies
} from './release-pull-request-handler.ts';

type ReleasePullRequestCommandsDependencies = Except<ReleasePullRequestHandlerDependencies, 'flags' | 'trace'> & {
    readonly getTraceEnabled: () => boolean;
    readonly recordExitCode: (exitCode: number) => void;
};

type MaintainArguments = { readonly noDryRun: ReturnType<typeof flag>; };
type MaintainValues = { readonly noDryRun: boolean; };
type OptionalStringType = ReturnType<typeof optional<typeof string>>;
type AuthorizeArguments = { readonly releasePullRequestNumber: ReturnType<typeof option<OptionalStringType>>; };
type AuthorizeValues = { readonly releasePullRequestNumber: string | undefined; };
type ReleasePullRequestCommands = {
    readonly maintain: ReturnType<typeof defineCommand<MaintainArguments, (values: MaintainValues) => Promise<void>>>;
    readonly validate: ReturnType<typeof defineCommand<Readonly<Record<PropertyKey, never>>, () => Promise<void>>>;
    readonly 'authorize-publish': ReturnType<
        typeof defineCommand<AuthorizeArguments, (values: AuthorizeValues) => Promise<void>>
    >;
};

export const releasePullRequestCommandName = 'release-pull-request';

export function createReleasePullRequestCommands(
    dependencies: ReleasePullRequestCommandsDependencies
): ReturnType<typeof defineCommandGroup<ReleasePullRequestCommands>> {
    const { getTraceEnabled, recordExitCode, ...handlerDependencies } = dependencies;
    const releasePullRequestNumberType = optional(string);

    async function runReleasePullRequest(flags: ReleasePullRequestHandlerDependencies['flags']): Promise<void> {
        recordExitCode(
            await runReleasePullRequestHandler({
                ...handlerDependencies,
                trace: getTraceEnabled(),
                flags
            })
        );
    }

    return defineCommandGroup({
        name: releasePullRequestCommandName,
        commands: {
            maintain: defineCommand({
                name: 'maintain',
                description: 'Creates or updates the generated release PR.',
                arguments: { noDryRun: flag({ long: 'no-dry-run' }) },
                async handler({ noDryRun }) {
                    await runReleasePullRequest({ command: 'maintain', noDryRun, releasePullRequestNumber: undefined });
                }
            }),
            validate: defineCommand({
                name: 'validate',
                description: 'Validates the release PR policy for the current GitHub event.',
                arguments: {},
                async handler() {
                    await runReleasePullRequest({ command: 'validate', releasePullRequestNumber: undefined });
                }
            }),
            'authorize-publish': defineCommand({
                name: 'authorize-publish',
                description: 'Authorizes publishing from a merged release PR.',
                arguments: {
                    releasePullRequestNumber: option({
                        long: 'release-pull-request',
                        type: releasePullRequestNumberType
                    })
                },
                async handler({ releasePullRequestNumber }) {
                    await runReleasePullRequest({ command: 'authorize-publish', releasePullRequestNumber });
                }
            })
        }
    });
}
