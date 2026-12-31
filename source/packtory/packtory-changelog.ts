import path from 'node:path';
import type {
    PullRequestLogConfiguration,
    PullRequestLogEngine,
    TargetChangelogSection
} from '../changelog/pull-request-log.ts';
import { compareValues } from '../common/sort-values.ts';
import type { GeneratedChangelog, ReleasePlanPackage } from './packtory-results.ts';
import { dependencyUpdateLabel, type ChangelogTarget } from './changelog-target.ts';
import { syntheticDependencyPullRequestIdentifier, changelogPullRequestsFor } from './changelog-pull-requests.ts';
import { createChangelogTarget, type ChangelogTargetCollectionInput } from './changelog-target-collection.ts';

export type GenerateChangelogInput = ChangelogTargetCollectionInput & {
    readonly currentDate: Date;
    readonly ignoredAttributionPaths: readonly string[];
    readonly packages: readonly ReleasePlanPackage[];
    readonly pullRequestLogEngine: Pick<
        PullRequestLogEngine,
        'renderGroupedTargetChangelog' | 'renderTargetChangelog'
    >;
};

function selectChangedPackages(packages: readonly ReleasePlanPackage[]): readonly ReleasePlanPackage[] {
    return packages.filter(function (packagePlan) {
        return packagePlan.changed;
    });
}

function sortUniqueValues(values: ReadonlySet<string>): readonly string[] {
    return Array.from(values).toSorted(compareValues);
}

function isChangelogFilePath(filePath: string): boolean {
    return path.posix.basename(filePath) === 'CHANGELOG.md';
}

function collectChangelogPaths(packages: readonly ReleasePlanPackage[]): readonly string[] {
    return sortUniqueValues(
        new Set(
            packages.flatMap(function (packagePlan) {
                return packagePlan.changelogSourceFiles.filter(isChangelogFilePath);
            })
        )
    );
}

function mergeIgnoredAttributionPaths(
    packages: readonly ReleasePlanPackage[],
    configuredPaths: readonly string[]
): readonly string[] {
    return sortUniqueValues(new Set([ ...collectChangelogPaths(packages), ...configuredPaths ]));
}

function pullRequestLogConfigurationForRendering(
    configuration: PullRequestLogConfiguration
): PullRequestLogConfiguration {
    if (configuration.validLabels.has(dependencyUpdateLabel())) {
        return configuration;
    }
    return {
        ...configuration,
        validLabels: new Map([ ...configuration.validLabels, [ dependencyUpdateLabel(), 'Dependency Upgrades' ] ])
    };
}

function createTargetSection(target: ChangelogTarget): TargetChangelogSection {
    return {
        targetName: target.packagePlan.name,
        unreleased: false,
        versionNumber: target.packagePlan.nextVersion,
        mergedPullRequests: changelogPullRequestsFor(target)
    };
}

function hasChangelogEntries(target: ChangelogTarget): boolean {
    return target.pullRequests.length > 0 || target.packagePlan.changelogDependencyUpdates.length > 0;
}

function removeSyntheticDependencyPullRequestLinks(markdown: string, githubRepository: string): string {
    return markdown.replaceAll(
        ` ([#${syntheticDependencyPullRequestIdentifier()}](https://github.com/${githubRepository}/pull/${syntheticDependencyPullRequestIdentifier()}))`,
        ''
    );
}

function createPackageMarkdownByName(
    input: GenerateChangelogInput,
    targets: readonly ChangelogTarget[]
): ReadonlyMap<string, string> {
    const configuration = pullRequestLogConfigurationForRendering(input.pullRequestLogConfiguration);
    return new Map(
        targets.filter(hasChangelogEntries).map(function (target) {
            const targetSection = createTargetSection(target);
            return [
                target.packagePlan.name,
                removeSyntheticDependencyPullRequestLinks(
                    input.pullRequestLogEngine.renderTargetChangelog({
                        configuration,
                        currentDate: input.currentDate,
                        githubRepository: input.githubRepository,
                        ...targetSection
                    }),
                    input.githubRepository
                )
            ] as const;
        })
    );
}

export async function generateChangelogOutputs(input: GenerateChangelogInput): Promise<GeneratedChangelog> {
    const packages = selectChangedPackages(input.packages);
    const ignoredAttributionPaths = mergeIgnoredAttributionPaths(packages, input.ignoredAttributionPaths);
    const configuration = pullRequestLogConfigurationForRendering(input.pullRequestLogConfiguration);
    const targets = await Promise.all(
        packages.map(async function (packagePlan) {
            return createChangelogTarget(input, packagePlan, ignoredAttributionPaths);
        })
    );
    const targetsWithEntries = targets.filter(hasChangelogEntries);

    return {
        groupedMarkdown: removeSyntheticDependencyPullRequestLinks(
            input.pullRequestLogEngine.renderGroupedTargetChangelog({
                configuration,
                currentDate: input.currentDate,
                githubRepository: input.githubRepository,
                targets: targetsWithEntries.map(createTargetSection)
            }),
            input.githubRepository
        ),
        packageNamesWithoutChangelogEntries: targets
            .filter(function (target) {
                return !hasChangelogEntries(target);
            })
            .map(function (target) {
                return target.packagePlan.name;
            }),
        packageMarkdownByName: createPackageMarkdownByName(input, targets)
    };
}
