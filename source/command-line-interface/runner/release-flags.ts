import type { NonEmptyTuple } from 'type-fest';

type FlagRule = {
    readonly failed: (flags: ReleaseFlags) => boolean;
    readonly message: string;
};

export type ReleaseFlags = {
    readonly githubRelease: boolean;
    readonly noDryRun: boolean;
    readonly publish: boolean;
    readonly push: boolean;
    readonly tag: boolean;
};

export function hasAction(flags: ReleaseFlags): boolean {
    return flags.publish || flags.tag || flags.push || flags.githubRelease;
}

function isPushWithoutTag(flags: ReleaseFlags): boolean {
    return flags.push && !flags.tag;
}

function isGitHubReleaseWithoutTagPublication(flags: ReleaseFlags): boolean {
    return flags.githubRelease && !(flags.tag && flags.push);
}

function isReleaseWriteWithoutMutationApproval(flags: ReleaseFlags): boolean {
    return hasAction(flags) && !flags.noDryRun;
}

const flagRules: NonEmptyTuple<FlagRule> = [
    { failed: isPushWithoutTag, message: '--push requires --tag' },
    { failed: isGitHubReleaseWithoutTagPublication, message: '--github-release requires --tag --push' },
    { failed: isReleaseWriteWithoutMutationApproval, message: 'Release writes require --no-dry-run' }
];

export function collectFlagIssues(flags: ReleaseFlags): readonly string[] {
    return flagRules.flatMap(function (rule) {
        return rule.failed(flags) ? rule.message : [];
    });
}
