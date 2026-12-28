import type { PackageProcessor } from '../packtory/package-processing/package-processor.ts';
import type { ProgressBroadcastProvider, StageName } from '../progress/progress-broadcaster.ts';

function emitTiming(
    progressBroadcaster: ProgressBroadcastProvider,
    packageName: string,
    stage: StageName,
    start: number
): void {
    if (!progressBroadcaster.hasSubscribers('stageTimed')) {
        return;
    }
    progressBroadcaster.emit('stageTimed', {
        packageName,
        stage,
        durationMilliseconds: performance.now() - start
    });
}

export function withFailureCapture<TOptions, TResult>(
    progressBroadcaster: ProgressBroadcastProvider,
    stage: StageName,
    execute: (options: TOptions) => Promise<TResult>,
    packageNameOf: (options: NoInfer<TOptions>) => string
): (options: TOptions) => Promise<TResult> {
    return async function (options: TOptions): Promise<TResult> {
        try {
            return await execute(options);
        } catch (error: unknown) {
            if (progressBroadcaster.hasSubscribers('packageFailed')) {
                progressBroadcaster.emit('packageFailed', {
                    packageName: packageNameOf(options),
                    stage,
                    message: error instanceof Error ? error.message : String(error)
                });
            }
            throw error;
        }
    };
}

export function withStageTimings(
    processor: PackageProcessor,
    progressBroadcaster: ProgressBroadcastProvider
): PackageProcessor {
    return {
        async resolveAndLink(options) {
            const start = performance.now();
            try {
                return await processor.resolveAndLink(options);
            } finally {
                emitTiming(progressBroadcaster, options.name, 'resolveAndLink', start);
            }
        },
        async resolveAndLinkWithPromotedDeclarationCompanions(options, promotions) {
            const start = performance.now();
            try {
                return await processor.resolveAndLinkWithPromotedDeclarationCompanions(
                    options,
                    promotions
                );
            } finally {
                emitTiming(progressBroadcaster, options.name, 'resolveAndLink', start);
            }
        },
        async build(options) {
            const start = performance.now();
            try {
                return await processor.build(options);
            } finally {
                emitTiming(progressBroadcaster, options.name, 'build', start);
            }
        },
        async buildAndPublish(options) {
            const start = performance.now();
            try {
                return await processor.buildAndPublish(options);
            } finally {
                emitTiming(progressBroadcaster, options.buildOptions.name, 'publish', start);
            }
        },
        async publishPreparedPackage(options, result) {
            const start = performance.now();
            try {
                return await processor.publishPreparedPackage(options, result);
            } finally {
                emitTiming(progressBroadcaster, options.buildOptions.name, 'publish', start);
            }
        },
        async tryBuildAndPublish(options) {
            const start = performance.now();
            try {
                return await processor.tryBuildAndPublish(options);
            } finally {
                emitTiming(progressBroadcaster, options.buildOptions.name, 'tryPublish', start);
            }
        }
    };
}
