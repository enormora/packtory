import assert from 'node:assert';
import type { ValidConfigurationResult } from '../configuration/validation.ts';
import type { AnalyzedBundle } from '../dead-code-eliminator/analyzed-bundle.ts';
import { mapDependencyGenerations } from '../directed-graph/graph.ts';
import { createScheduler } from '../packtory/scheduler.ts';
import { analyzeResolvedSchedule, type ResolvedPackageSchedule } from '../packtory/stages/package-analysis-stage.ts';
import { resolvePackages } from '../packtory/stages/package-resolution-stage.ts';
import { stubPackageProcessor, stubProgressBroadcaster } from './orchestrator-stub-fixtures.ts';
import { createLinkedBundle } from './package-processor-test-support.ts';

export async function resolvedPackageScheduleFixture(
    configuration: ValidConfigurationResult,
    analyze: (packageName: string) => AnalyzedBundle
): Promise<ResolvedPackageSchedule> {
    const linked = await resolvePackages(
        {
            packageProcessor: {
                ...stubPackageProcessor,
                async resolveAndLink({ name }) {
                    return createLinkedBundle(name);
                }
            },
            scheduler: createScheduler({ progressBroadcastProvider: stubProgressBroadcaster.provider }),
            progressBroadcaster: stubProgressBroadcaster
        },
        configuration
    );
    assert.ok(linked.isOk, 'Expected a completed resolution');
    return analyzeResolvedSchedule({
        deadCodeEliminator: {
            eliminateEmptySchedule() {
                return [];
            },
            async eliminateGenerations(generations) {
                return mapDependencyGenerations(generations, function (input) {
                    return { input, bundle: analyze(input.bundle.name) };
                });
            }
        }
    }, linked.value);
}
