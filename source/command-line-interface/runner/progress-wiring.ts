import type { PackagePublicationProgress, ProgressBroadcastConsumer } from '../../progress/progress-broadcaster.ts';
import type { TerminalSpinnerRenderer } from '../spinner/terminal-spinner-renderer.ts';

type PublishedVersionStatus = Exclude<PackagePublicationProgress['status'], 'already-published'>;
const versionMessages: Record<PublishedVersionStatus, { readonly label: string; readonly published: string; }> = {
    'initial-version': { label: 'First version', published: 'has been published' },
    'new-version': { label: 'New version', published: 'published' }
};

function describeDoneStatus(progress: PackagePublicationProgress): string {
    const { version, status, publication } = progress;
    if (status === 'already-published') {
        return `Nothing has changed, published version ${version} is already up-to-date`;
    }
    const { label, published } = versionMessages[status];
    const outcome = publication.type === 'staged' ? `staged (${publication.stageIdentifier})` : published;
    return `${label} ${version} ${outcome}`;
}

export type PublicationSpinner = Pick<TerminalSpinnerRenderer, 'add' | 'stop' | 'updateMessage'>;

export function registerProgressListeners(
    progressBroadcaster: ProgressBroadcastConsumer,
    spinnerRenderer: PublicationSpinner
): void {
    progressBroadcaster.on('scheduled', function (payload) {
        spinnerRenderer.add(payload.packageName, payload.packageName, 'Scheduled …');
    });

    progressBroadcaster.on('error', function (payload) {
        spinnerRenderer.stop(payload.packageName, 'failure', payload.error.message);
    });

    progressBroadcaster.on('skipped', function (payload) {
        spinnerRenderer.stop(payload.packageName, 'skipped', `Skipped: ${payload.reason}`);
    });

    progressBroadcaster.on('done', function (payload) {
        spinnerRenderer.stop(
            payload.packageName,
            'success',
            describeDoneStatus(payload)
        );
    });

    progressBroadcaster.on('building', function (payload) {
        spinnerRenderer.updateMessage(payload.packageName, `Building package with version ${payload.version}`);
    });

    progressBroadcaster.on('rebuilding', function (payload) {
        spinnerRenderer.updateMessage(payload.packageName, `Rebuilding package with version ${payload.version}`);
    });
}
