import type { ValidConfigurationWithoutRegistryResult } from '../configuration/validation.ts';
import type { BundleSymbolInspection, SymbolGenerationInspector } from '../dead-code-eliminator/analyzed-bundle.ts';
import { maybeEmitElimination } from '../dead-code-eliminator/elimination-emitter.ts';
import type { PackageResolutionDependencies } from './stages/package-resolution-stage.ts';
import { inspectResolvedPackageFor } from './packtory-package-inspection.ts';
import type { PackageSymbolInspectionResult } from './packtory-results.ts';

type PackageSymbolInspectionDependencies = PackageResolutionDependencies & {
    readonly inspectSymbols: SymbolGenerationInspector;
};

export function createInspectPackageSymbolsValidated(
    dependencies: PackageSymbolInspectionDependencies
): (validated: ValidConfigurationWithoutRegistryResult, packageName: string) => Promise<PackageSymbolInspectionResult> {
    return async function inspectPackageSymbolsValidated(validated, packageName) {
        const inspected = new Map<string, BundleSymbolInspection>();
        return inspectResolvedPackageFor(
            {
                ...dependencies,
                deadCodeEliminator: {
                    eliminateEmptySchedule() {
                        maybeEmitElimination(dependencies.progressBroadcaster.provider, []);
                        return [];
                    },
                    async eliminateGenerations(generations) {
                        const inspections = await dependencies.inspectSymbols(generations);
                        for (const inspection of inspections.flat()) {
                            inspected.set(inspection.bundle.name, inspection);
                        }
                        return inspections;
                    }
                }
            },
            validated,
            packageName,
            function (target) {
                return {
                    packageName: target.resolveOptions.name,
                    symbols: Array
                        .from(inspected.values())
                        .filter(function (inspection) {
                            return inspection.bundle.name === target.resolveOptions.name;
                        })
                        .flatMap(function (inspection) {
                            return inspection.symbols;
                        })
                };
            }
        );
    };
}
