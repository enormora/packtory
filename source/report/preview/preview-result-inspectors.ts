import { partialFailureMessages, type BatchOutcomeResult } from '../../packtory/partial-result.ts';
import { previewResultType } from '../../packtory/packtory-results.ts';

type SuccessfulPreview = {
    readonly resultType: typeof previewResultType.success;
    readonly previewable: true;
    readonly issues: readonly [];
};

type InvalidPreview = {
    readonly resultType: typeof previewResultType.checks | typeof previewResultType.configuration;
    readonly previewable: false;
};

type PartialPreview = {
    readonly resultType: typeof previewResultType.partial;
    readonly previewable: boolean;
};

type PreviewIssues = { readonly issues: readonly [string, ...(readonly string[])]; };
export type FailedPreview = PreviewIssues & (InvalidPreview | PartialPreview);

export type PreviewResult = FailedPreview | SuccessfulPreview;

export function describePreviewResult<T>(result: BatchOutcomeResult<T>): PreviewResult {
    if (result.isOk) {
        return { resultType: previewResultType.success, previewable: true, issues: [] };
    }

    const { error } = result;
    if (error.type === previewResultType.partial) {
        return {
            resultType: error.type,
            previewable: error.succeeded.length > 0,
            issues: partialFailureMessages(error)
        };
    }

    return { resultType: error.type, previewable: false, issues: error.issues };
}
