import type { PublishSettings } from '../../configuration/publish-settings.ts';
import { matchAutomaticModeError } from '../publish-error/auto-mode-error-matching.ts';
import { ensureError } from '../../common/error-normalization.ts';
import { matchFileModeError } from '../publish-error/file-mode-error-matching.ts';

type NoProvenance = {
    readonly access: PublishSettings['access'];
    readonly provenance?: never;
    readonly provenanceFile?: never;
};

type AutomaticProvenance = {
    readonly access: 'public';
    readonly provenance: true;
    readonly provenanceFile?: never;
};

type FileProvenance = {
    readonly access: 'public';
    readonly provenance?: never;
    readonly provenanceFile: string;
};

type PublishOptionsForLibnpmpublish = AutomaticProvenance | FileProvenance | NoProvenance;

export function buildPublishOptionsForPublishSettings(
    publishSettings: Readonly<PublishSettings>
): PublishOptionsForLibnpmpublish {
    if (publishSettings.provenance?.type === 'automatic') {
        return { access: 'public', provenance: true };
    }

    if (publishSettings.provenance?.type === 'file') {
        return { access: 'public', provenanceFile: publishSettings.provenance.path };
    }

    return { access: publishSettings.access };
}

function getProvenanceFilePath(publishSettings: Readonly<PublishSettings>): string | undefined {
    return publishSettings.provenance?.type === 'file'
        ? publishSettings.provenance.path
        : undefined;
}

export function remapPublishError(error: unknown, publishSettings: Readonly<PublishSettings>): Error {
    const automaticModeError = matchAutomaticModeError(error);
    if (automaticModeError !== undefined) {
        return automaticModeError;
    }

    const filePath = getProvenanceFilePath(publishSettings);
    if (filePath !== undefined) {
        const fileModeError = matchFileModeError(error, filePath);
        if (fileModeError !== undefined) {
            return fileModeError;
        }
    }

    return ensureError(error);
}
