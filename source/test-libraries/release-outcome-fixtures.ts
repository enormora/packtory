import { Result } from 'true-myth';
import type { ReleaseDiffAllOutcome, ReleasePlanOutcome } from '../packtory/packtory-results.ts';
import { releasePackage } from './changelog-handler-fixtures.ts';
import { createBuildReportFixture } from './preview-fixtures.ts';
import { createPackageReleaseDiff } from './release-diff-fixtures.ts';
import { toReleaseDiffOutcome } from './result-helpers.ts';

export function unchangedReleaseDiffOutcome(): ReleaseDiffAllOutcome {
    const packageDiff = createPackageReleaseDiff({ state: 'unchanged' });
    return toReleaseDiffOutcome(Result.ok([ packageDiff ]));
}

export function unchangedReleasePlanOutcome(): ReleasePlanOutcome {
    const plannedPackage = releasePackage({ artifactState: 'unchanged' });
    return {
        result: Result.ok({ packages: [ plannedPackage ] }),
        getReport: createBuildReportFixture
    };
}
