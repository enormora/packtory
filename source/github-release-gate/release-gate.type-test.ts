import { expect, test } from 'tstyche';
import type { GitHubReleaseGateDecision } from './release-gate.ts';

test('publish decisions accept only reasons that allow a release', function () {
    type Allowed = Extract<GitHubReleaseGateDecision, { readonly shouldPublish: true; }>;

    expect<Allowed['reason']>().type.toBeAssignableFrom<'quiet_period_elapsed'>();
    expect<Allowed['reason']>().type.not.toBeAssignableFrom<'ci_not_green'>();
    expect<Allowed['reason']>().type.not.toBeAssignableFrom<'release_unchanged'>();
});

test('deferred decisions cannot report an elapsed publish window', function () {
    type Deferred = Extract<GitHubReleaseGateDecision, { readonly shouldPublish: false; }>;

    expect<Deferred['reason']>().type.toBeAssignableFrom<'activity_not_stale'>();
    expect<Deferred['reason']>().type.not.toBeAssignableFrom<'max_latency_elapsed'>();
});
