import { describe, expect, test } from 'tstyche';
import type { ArtifactEntry } from '../../progress/progress-broadcaster.ts';
import type { ChangedPreviewArtifact, PreviewArtifact } from './artifact-tree-builder.ts';
import type { WorkspaceComparison } from './workspace-comparison.ts';
import type { ComparisonRow } from './workspace-import-comparison.ts';
import type { DiffableArtifact } from './preview-document-diff.ts';

describe('artifact diffs', function () {
    test('a changed artifact requires the source path that produced it', function () {
        expect<ArtifactEntry>().type.not.toBeAssignableFrom<{
            readonly path: string;
            readonly sizeBytes: number;
            readonly kind: 'source';
            readonly status: 'changed';
            readonly badges: readonly [];
        }>();
        expect<Extract<ArtifactEntry, { readonly status: 'generated'; }>['badges']>().type.toBe<readonly []>();
    });

    test('diffs require a changed source artifact with a code path and source path', function () {
        expect<DiffableArtifact['kind']>().type.toBe<'source'>();
        expect<DiffableArtifact['status']>().type.toBe<'changed'>();
        expect<DiffableArtifact['sourcePath']>().type.toBe<string>();
        expect<DiffableArtifact['path']>().type.toBeAssignableFrom<'index.tsx'>();
        expect<DiffableArtifact['path']>().type.not.toBeAssignableFrom<'README.md'>();
        expect<Extract<PreviewArtifact, { readonly diff: unknown; }>>().type.toBe<ChangedPreviewArtifact>();
    });

    test('workspace comparison rows require the source tree used to produce them', function () {
        expect<WorkspaceComparison>().type.not.toBeAssignableFrom<{
            readonly sourceTree: undefined;
            readonly comparisonRows: readonly [];
        }>();
    });
});

test('unresolved comparisons carry the unresolved export diagnostic', function () {
    expect<ComparisonRow>().type.not.toBeAssignableFrom<{
        readonly label: string;
        readonly before: 'resolved';
        readonly after: 'unknown exports';
        readonly status: 'unresolved';
    }>();
});
