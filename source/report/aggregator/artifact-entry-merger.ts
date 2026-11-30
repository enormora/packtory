import type { ArtifactBadge, ArtifactEntry } from '../../progress/progress-broadcaster.ts';

export function mergeArtifactEntry(
    entry: ArtifactEntry,
    rewrittenSourcePaths: ReadonlySet<string>,
    transformedSourcePaths: ReadonlySet<string>
): ArtifactEntry {
    if (entry.status === 'generated') {
        return entry;
    }
    const rewritten = rewrittenSourcePaths.has(entry.sourcePath);
    const transformed = transformedSourcePaths.has(entry.sourcePath);
    const badges = new Set<ArtifactBadge>(entry.badges);
    if (rewritten) {
        badges.add('import-path-rewrite');
    }
    if (transformed) {
        badges.add('dead-code-elimination');
    }
    return { ...entry, status: rewritten || transformed ? 'changed' : entry.status, badges: Array.from(badges) };
}
