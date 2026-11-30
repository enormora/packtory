import { isDefined, pickBy } from 'remeda';
import type { ArtifactEntry } from '../../progress/progress-broadcaster.ts';
import { mergeArtifactEntry } from './artifact-entry-merger.ts';
import type { PackageReport } from './report-types.ts';

export function decorateArtifactEntries(
    entries: readonly ArtifactEntry[],
    decisions: PackageReport['decisions'] | undefined
): readonly ArtifactEntry[] {
    const rewrittenSourcePaths = new Set(
        decisions?.linker?.rewrites.map(function (rewrite) {
            return rewrite.file;
        })
    );
    const transformedSourcePaths = new Set(
        decisions
            ?.deadCodeElimination
            ?.files
            .filter(function (file) {
                return file.decision === 'transformed';
            })
            .map(function (file) {
                return file.path;
            })
    );
    return entries.map(function (artifact) {
        return mergeArtifactEntry(artifact, rewrittenSourcePaths, transformedSourcePaths);
    });
}

function buildOutputs(entry: PackageReport): PackageReport['outputs'] {
    if (entry.outputs === undefined) {
        return undefined;
    }
    return {
        tarball: {
            totalBytes: entry.outputs.tarball.totalBytes,
            entries: decorateArtifactEntries(entry.outputs.tarball.entries, entry.decisions)
        }
    };
}

export function toPackageReport(entry: PackageReport): PackageReport {
    return pickBy({
        workspaceSnapshot: entry.workspaceSnapshot,
        packageSnapshot: entry.packageSnapshot,
        decisions: entry.decisions,
        timings: entry.timings,
        inputs: entry.inputs,
        outputs: buildOutputs(entry),
        publication: entry.publication,
        eliminatedSourceFiles: entry.eliminatedSourceFiles,
        failure: entry.failure
    }, isDefined);
}
