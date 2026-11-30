type NoPublication = { readonly type: 'none'; };
type PublishedToRegistry = { readonly type: 'published'; };
type StagedForApproval = { readonly type: 'staged'; readonly stageIdentifier: string; };

export type RegistryPublicationOutcome = PublishedToRegistry | StagedForApproval;
export type PublicationOutcome = NoPublication | RegistryPublicationOutcome;

export const publishedReleaseStatus = {
    alreadyPublished: 'already-published',
    initialVersion: 'initial-version',
    newVersion: 'new-version'
} as const;

export type ReleasePublicationState = {
    readonly status: typeof publishedReleaseStatus.alreadyPublished;
    readonly publication: NoPublication;
} | {
    readonly status: typeof publishedReleaseStatus.initialVersion | typeof publishedReleaseStatus.newVersion;
    readonly publication: PublicationOutcome;
};

export const noPublication: NoPublication = { type: 'none' };
export const publishedToRegistry: PublishedToRegistry = { type: 'published' };

export function stagedForApproval(stageIdentifier: string): StagedForApproval {
    return { type: 'staged', stageIdentifier };
}
