import { expect, test } from 'tstyche';
import type { PreviewDocument } from '../preview/preview-document.ts';
import type { ReleaseDiffDocument } from '../release-diff/release-diff-document.ts';
import type { FailurePreviewDocument } from './terminal-preview-renderer.ts';
import type { FailureReleaseDiffDocument } from './terminal-release-diff-renderer.ts';

test('failure rendering rejects successful reports and requires an issue', function () {
    expect<FailurePreviewDocument>().type.not.toBeAssignableFrom<
        Extract<PreviewDocument, { readonly resultType: 'success'; }>
    >();
    expect<FailureReleaseDiffDocument>().type.not.toBeAssignableFrom<
        Extract<ReleaseDiffDocument, { readonly resultType: 'success'; }>
    >();
    expect<FailurePreviewDocument['issues']>().type.not.toBeAssignableFrom<readonly []>();
    expect<FailureReleaseDiffDocument['issues']>().type.not.toBeAssignableFrom<readonly []>();
});
