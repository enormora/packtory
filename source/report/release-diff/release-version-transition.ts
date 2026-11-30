export type ReleaseVersionLabels<TPreviousVersion extends string = string> = {
    readonly previousVersionLabel: TPreviousVersion;
    readonly versionTransition: `${TPreviousVersion} -> ${string}`;
};

export function formatReleaseVersions<TPreviousVersion extends string>(
    previousVersion: TPreviousVersion,
    chosenVersion: string
): ReleaseVersionLabels<TPreviousVersion> {
    return { previousVersionLabel: previousVersion, versionTransition: `${previousVersion} -> ${chosenVersion}` };
}

export type FirstReleaseVersionLabels = ReleaseVersionLabels<'(unpublished)'>;

export function formatFirstReleaseVersion(chosenVersion: string): FirstReleaseVersionLabels {
    return formatReleaseVersions('(unpublished)', chosenVersion);
}
