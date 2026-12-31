import type { ReleasePlanPackage } from '../../packtory/packtory-results.ts';

export type ReleaseTarget = {
    readonly name: string;
    readonly tagName: string;
    readonly targetHead: string | undefined;
    readonly version: string;
};

export type PublishedReleaseTarget = ReleaseTarget & {
    readonly targetHead: string;
};

function targetFromPlanPackage(packagePlan: ReleasePlanPackage): ReleaseTarget {
    return {
        name: packagePlan.name,
        version: packagePlan.nextVersion,
        tagName: `${packagePlan.name}@${packagePlan.nextVersion}`,
        targetHead: packagePlan.currentGitHead
    };
}

export function requireTargetHead(target: ReleaseTarget): PublishedReleaseTarget {
    if (target.targetHead === undefined) {
        throw new Error(`GitHub tag target for "${target.tagName}" could not be determined`);
    }
    return { ...target, targetHead: target.targetHead };
}

export function selectChangedTargets(packages: readonly ReleasePlanPackage[]): readonly ReleaseTarget[] {
    return packages
        .filter(function (packagePlan) {
            return packagePlan.changed;
        })
        .map(targetFromPlanPackage);
}

export function selectCurrentHeadPublishedTargets(
    packages: readonly ReleasePlanPackage[]
): readonly PublishedReleaseTarget[] {
    return packages.flatMap(function (packagePlan) {
        const targetHead = packagePlan.currentGitHead;
        if (targetHead === undefined || packagePlan.latestRegistryMetadata?.gitHead !== targetHead) {
            return [];
        }
        return { ...targetFromPlanPackage(packagePlan), targetHead };
    });
}

export function mapTargetsByName(targets: readonly ReleaseTarget[]): ReadonlyMap<string, ReleaseTarget> {
    return new Map(
        targets.map(function (target) {
            return [ target.name, target ];
        })
    );
}

export function mergeTargets(
    ...targetGroups: readonly (readonly PublishedReleaseTarget[])[]
): readonly PublishedReleaseTarget[] {
    const targetsByName = new Map(
        targetGroups.flatMap(function (targets) {
            return targets.map(function (target) {
                return [ target.name, target ] as const;
            });
        })
    );
    return Array.from(targetsByName.values());
}
