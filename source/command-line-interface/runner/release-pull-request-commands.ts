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
type MaintainCommandName = 'maintain';
type ValidateCommandName = 'validate';
type AuthorizePublishCommandName = 'authorize-publish';

const maintainCommandName: MaintainCommandName = 'maintain';
const validateCommandName: ValidateCommandName = 'validate';
const authorizePublishCommandName: AuthorizePublishCommandName = 'authorize-publish';

type ReleasePullRequestCommands = {
    readonly [maintainCommandName]: ReturnType<
        typeof defineCommand<MaintainArguments, (values: MaintainValues) => Promise<void>>
    >;
    readonly [validateCommandName]: ReturnType<
        typeof defineCommand<Readonly<Record<PropertyKey, never>>, () => Promise<void>>
    >;
    readonly [authorizePublishCommandName]: ReturnType<
        typeof defineCommand<AuthorizeArguments, (values: AuthorizeValues) => Promise<void>>
    >;
};

type ReleasePullRequestCommandName = 'release-pull-request';
export const releasePullRequestCommandName: ReleasePullRequestCommandName = 'release-pull-request';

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
            [maintainCommandName]: defineCommand({
                name: maintainCommandName,
                description: 'Creates or updates the generated release PR.',
                arguments: { noDryRun: flag({ long: 'no-dry-run' }) },
                async handler({ noDryRun }) {
                    await runReleasePullRequest({
                        command: maintainCommandName,
                        noDryRun,
                        releasePullRequestNumber: undefined
                    });
                }
            }),
            [validateCommandName]: defineCommand({
                name: validateCommandName,
                description: 'Validates the release PR policy for the current GitHub event.',
                arguments: {},
                async handler() {
                    await runReleasePullRequest({ command: validateCommandName, releasePullRequestNumber: undefined });
                }
            }),
            [authorizePublishCommandName]: defineCommand({
                name: authorizePublishCommandName,
                description: 'Authorizes publishing from a merged release PR.',
                arguments: {
                    releasePullRequestNumber: option({
                        long: 'release-pull-request',
                        type: releasePullRequestNumberType
                    })
                },
                async handler({ releasePullRequestNumber }) {
                    await runReleasePullRequest({ command: authorizePublishCommandName, releasePullRequestNumber });
                }
            })
        }
    });
}
