import type { LinkedBundle } from '../linker/linked-bundle.ts';
import type { FileDecision, ProgressBroadcastProvider } from '../progress/progress-broadcaster.ts';
import type { AnalyzedBundle } from './analyzed-bundle.ts';

type EliminationReportInput = readonly [
    original: Pick<LinkedBundle, 'contents'>,
    analyzed: Pick<AnalyzedBundle, 'contents' | 'name'>
];

function buildFileDecisions(
    original: EliminationReportInput[0],
    analyzed: EliminationReportInput[1]
): readonly FileDecision[] {
    const analyzedBySourcePath = new Map(
        analyzed.contents.map(function (entry) {
            return [ entry.fileDescription.inputFilePath, entry ] as const;
        })
    );
    return original.contents.map(function (entry): FileDecision {
        const emitted = analyzedBySourcePath.get(entry.fileDescription.inputFilePath);
        const sourceBytes = Buffer.byteLength(entry.fileDescription.content);
        if (emitted === undefined) {
            return {
                path: entry.fileDescription.inputFilePath,
                decision: 'eliminated',
                reason: 'not-emitted-after-analysis',
                sourceBytes
            };
        }
        if (entry.fileDescription.content !== emitted.fileDescription.content) {
            return {
                path: entry.fileDescription.inputFilePath,
                decision: 'transformed',
                reason: 'rewritten-after-analysis',
                sourceBytes,
                outputBytes: Buffer.byteLength(emitted.fileDescription.content)
            };
        }
        return {
            path: entry.fileDescription.inputFilePath,
            decision: 'kept',
            reason: 'reachable',
            sourceBytes
        };
    });
}

export function maybeEmitElimination(
    broadcaster: ProgressBroadcastProvider,
    eliminations: readonly EliminationReportInput[]
): void {
    if (!broadcaster.hasSubscribers('eliminationCompleted')) {
        return;
    }
    broadcaster.emit('eliminationCompleted', {
        perBundle: eliminations.map(function ([ original, analyzed ]) {
            return {
                packageName: analyzed.name,
                files: buildFileDecisions(original, analyzed),
                droppedSymbols: [],
                seeds: []
            };
        })
    });
}
