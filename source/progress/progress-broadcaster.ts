import { AsyncLocalStorage } from 'node:async_hooks';
import type { WorkspaceSnapshot } from '../report/inspectors/inspect-workspace.ts';
import type { ReleasePublicationState } from '../bundle-emitter/publication-outcome.ts';

export type StageName = 'build' | 'eliminate' | 'publish' | 'resolveAndLink' | 'tryPublish';

export type IncludedFile = {
    readonly path: string;
    readonly reason: string;
};

export type ExcludedFile = {
    readonly specifier: string;
    readonly reason: string;
};

export type ImportRewrite = {
    readonly file: string;
    readonly fromSpecifier: string;
    readonly toSpecifier: string;
    readonly targetBundle: string;
};

export type ArtifactStatus = ArtifactEntry['status'];

export type ArtifactBadge = 'dead-code-elimination' | 'import-path-rewrite';

type FileDecisionDetails = {
    readonly path: string;
    readonly reason: string;
    readonly sourceBytes: number;
};

type EliminatedFileDecision = FileDecisionDetails & {
    readonly decision: 'eliminated';
    readonly outputBytes?: never;
};

type KeptFile = { readonly decision: 'kept'; readonly outputBytes?: never; };
type TransformedFile = { readonly decision: 'transformed'; readonly outputBytes: number; };
type RetainedFile = KeptFile | TransformedFile;
export type RetainedFileDecision = FileDecisionDetails & RetainedFile;

export type FileDecision = EliminatedFileDecision | RetainedFileDecision;

export type DroppedSymbol = {
    readonly file: string;
    readonly symbolName: string;
    readonly kind: string;
    readonly reason: string;
};

export type CrossBundleSeed = {
    readonly binding: string;
    readonly sourceBundle: string;
    readonly consumerBundle: string;
    readonly gatedBy: string;
};

type EliminationBundleResult = {
    readonly packageName: string;
    readonly files: readonly FileDecision[];
    readonly droppedSymbols: readonly DroppedSymbol[];
    readonly seeds: readonly CrossBundleSeed[];
};

export type VersionTrigger = 'auto-patch-bump' | 'initial' | 'minimum' | 'pinned';

export type FieldProvenance = {
    readonly source: 'additionalAttributes' | 'derived' | 'mainPackageManifest';
    readonly note?: string;
};

type ArtifactEntryDetails = {
    readonly path: string;
    readonly sizeBytes: number;
    readonly kind: 'additional' | 'manifest' | 'software-bill-of-materials' | 'source';
};

type GeneratedArtifactEntry = {
    readonly sourcePath?: never;
    readonly status: 'generated';
    readonly badges: readonly [];
};

type SourcedArtifactEntry = {
    readonly sourcePath: string;
    readonly status: 'changed' | 'unchanged';
    readonly badges: readonly ArtifactBadge[];
};

export type ArtifactEntry = ArtifactEntryDetails & (GeneratedArtifactEntry | SourcedArtifactEntry);

export type EliminatedSourceFile = {
    readonly path: string;
    readonly reason: string;
    readonly sourceBytes: number;
    readonly outputBytes?: never;
};

export type RedactedConfiguration = Readonly<Record<string, unknown>>;

type ProgressEventPayload = {
    readonly packageName: string;
    readonly version: string;
};

type ScheduledEventPayload = {
    readonly packageName: string;
};

type ResolvingEventPayload = {
    readonly packageName: string;
};

type LinkingEventPayload = {
    readonly packageName: string;
};

type ErrorPayload = {
    readonly packageName: string;
    readonly error: Error;
};

export type PackagePublicationProgress = ReleasePublicationState & { readonly version: string; };

type DonePayload = PackagePublicationProgress & { readonly packageName: string; };

type InputsResolvedPayload = {
    readonly packageName: string;
    readonly roots: Readonly<Record<string, string>>;
    readonly sourceFileCount: number;
    readonly siblingVersions: Readonly<Record<string, string>>;
};

type EffectiveConfigurationResolvedPayload = {
    readonly packageName: string;
    readonly configuration: RedactedConfiguration;
};

type ScanCompletedPayload = {
    readonly packageName: string;
    readonly included: readonly IncludedFile[];
    readonly excluded: readonly ExcludedFile[];
};

type LinkingCompletedPayload = {
    readonly packageName: string;
    readonly rewrites: readonly ImportRewrite[];
};

type EliminationCompletedPayload = {
    readonly perBundle: readonly EliminationBundleResult[];
};

type VersionDeterminedPayload = {
    readonly packageName: string;
    readonly previousVersion: string | undefined;
    readonly chosenVersion: string;
    readonly trigger: VersionTrigger;
};

type PackageManifestAssembledPayload = {
    readonly packageName: string;
    readonly fields: Readonly<Record<string, FieldProvenance>>;
};

type ArtifactsCollectedPayload = {
    readonly packageName: string;
    readonly entries: readonly ArtifactEntry[];
};

type StageTimedPayload = {
    readonly packageName: string;
    readonly stage: StageName;
    readonly durationMilliseconds: number;
};

type PackageFailedPayload = {
    readonly packageName: string;
    readonly stage: StageName;
    readonly message: string;
};

export type Events = {
    readonly packageCaptured: { readonly packageName: string; readonly snapshot: WorkspaceSnapshot; };
    readonly workspaceCaptured: { readonly packageName: string; readonly snapshot: WorkspaceSnapshot; };
    readonly scheduled: ScheduledEventPayload;
    readonly skipped: { readonly packageName: string; readonly reason: string; };
    readonly resolving: ResolvingEventPayload;
    readonly linking: LinkingEventPayload;
    readonly building: ProgressEventPayload;
    readonly rebuilding: ProgressEventPayload;
    readonly publishing: ProgressEventPayload;
    readonly done: DonePayload;
    readonly error: ErrorPayload;
    readonly inputsResolved: InputsResolvedPayload;
    readonly effectiveConfigurationResolved: EffectiveConfigurationResolvedPayload;
    readonly scanCompleted: ScanCompletedPayload;
    readonly linkingCompleted: LinkingCompletedPayload;
    readonly eliminationCompleted: EliminationCompletedPayload;
    readonly versionDetermined: VersionDeterminedPayload;
    readonly packageManifestAssembled: PackageManifestAssembledPayload;
    readonly artifactsCollected: ArtifactsCollectedPayload;
    readonly stageTimed: StageTimedPayload;
    readonly packageFailed: PackageFailedPayload;
};

type Listener<TPayload> = (payload: TPayload) => void;

type ProgressEventNames = readonly [
    'building',
    'done',
    'error',
    'linking',
    'publishing',
    'rebuilding',
    'resolving',
    'scheduled',
    'skipped'
];

type ProgressEventName = ProgressEventNames[number];

export type ProgressBroadcastProvider = {
    readonly emit: <TEventName extends keyof Events>(eventName: TEventName, payload: Events[TEventName]) => void;
    readonly hasSubscribers: (eventName: keyof Events) => boolean;
};

export type ProgressBroadcastConsumer = {
    readonly on: <TEventName extends keyof Events>(
        eventName: TEventName,
        listener: Listener<Events[TEventName]>
    ) => void;
    readonly off: <TEventName extends keyof Events>(
        eventName: TEventName,
        listener: Listener<Events[TEventName]>
    ) => void;
};

export type PublicProgressBroadcastConsumer = {
    readonly on: <TEventName extends ProgressEventName>(
        eventName: TEventName,
        listener: Listener<Events[TEventName]>
    ) => void;
    readonly off: <TEventName extends ProgressEventName>(
        eventName: TEventName,
        listener: Listener<Events[TEventName]>
    ) => void;
};

export type ProgressBroadcaster = {
    readonly observe: <T>(observer: ProgressBroadcastProvider, operation: () => Promise<T> | T) => Promise<T>;
    readonly provider: ProgressBroadcastProvider;
    readonly consumer: ProgressBroadcastConsumer;
};

function createListenerRegistry(): { [TEventName in keyof Events]: Set<Listener<Events[TEventName]>>; } {
    return {
        packageCaptured: new Set(),
        workspaceCaptured: new Set(),
        scheduled: new Set(),
        skipped: new Set(),
        resolving: new Set(),
        linking: new Set(),
        building: new Set(),
        rebuilding: new Set(),
        publishing: new Set(),
        done: new Set(),
        error: new Set(),
        inputsResolved: new Set(),
        effectiveConfigurationResolved: new Set(),
        scanCompleted: new Set(),
        linkingCompleted: new Set(),
        eliminationCompleted: new Set(),
        versionDetermined: new Set(),
        packageManifestAssembled: new Set(),
        artifactsCollected: new Set(),
        stageTimed: new Set(),
        packageFailed: new Set()
    };
}

export function createProgressBroadcaster(): ProgressBroadcaster {
    const listeners = createListenerRegistry();
    const observations = new AsyncLocalStorage<ProgressBroadcastProvider>();

    return {
        async observe(observer, operation) {
            let active = true;
            const scopedObserver: ProgressBroadcastProvider = {
                emit(eventName, payload) {
                    if (active) {
                        observer.emit(eventName, payload);
                    }
                },
                hasSubscribers(eventName) {
                    return active && observer.hasSubscribers(eventName);
                }
            };
            try {
                return await observations.run(scopedObserver, operation);
            } finally {
                active = false;
            }
        },
        provider: {
            emit(eventName, payload) {
                listeners[eventName].forEach(function (listener) {
                    listener(payload);
                });
                observations.getStore()?.emit(eventName, payload);
            },
            hasSubscribers(eventName) {
                return listeners[eventName].size > 0 || observations.getStore()?.hasSubscribers(eventName) === true;
            }
        },
        consumer: {
            on(eventName, listener) {
                listeners[eventName].add(listener);
            },
            off(eventName, listener) {
                listeners[eventName].delete(listener);
            }
        }
    };
}
