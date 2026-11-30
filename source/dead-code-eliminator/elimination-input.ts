import { declarationCompanionCandidates } from '../common/declaration-companion-paths.ts';
import type { DeadCodeEliminationSettings } from '../configuration/dead-code-elimination-settings.ts';
import type { PackageWithPlan } from '../configuration/package-graph-builder.ts';
import type { LinkedBundle } from '../linker/linked-bundle.ts';
import { packageRoots } from '../package-surface/manifest-surface.ts';
import { rootTargetFilePaths } from '../package-surface/root-registry.ts';
import type { EliminationInput } from './analyzed-bundle.ts';

function entryPointFilePathsFor(
    bundle: LinkedBundle,
    rootTargetPaths: Iterable<string>,
    substitutionPublicModuleInputFilePaths: ReadonlySet<string>
): ReadonlySet<string> {
    const entryPoints = new Set(rootTargetPaths);
    let targetPathsByInputPath: ReadonlyMap<string, string> | null = null;
    substitutionPublicModuleInputFilePaths.forEach(function (inputFilePath) {
        targetPathsByInputPath = targetPathsByInputPath ?? new Map(bundle.contents.map(function ({ fileDescription }) {
            return [ fileDescription.inputFilePath, fileDescription.targetFilePath ] as const;
        }));
        const targetFilePath = targetPathsByInputPath.get(inputFilePath);
        if (targetFilePath === undefined) {
            return;
        }
        entryPoints.add(targetFilePath);
        for (const companion of declarationCompanionCandidates(targetFilePath)) {
            entryPoints.add(companion);
        }
    });
    return entryPoints;
}

function prepareWithEntryRoots(
    bundle: LinkedBundle,
    rootTargetPaths: Iterable<string>,
    substitutionPublicModuleInputFilePaths: ReadonlySet<string>,
    settings: DeadCodeEliminationSettings | undefined
): EliminationInput {
    return {
        bundle,
        entryPointFilePaths: entryPointFilePathsFor(bundle, rootTargetPaths, substitutionPublicModuleInputFilePaths),
        deadCodeElimination: {
            enabled: settings?.enabled ?? true,
            pureImports: settings?.pureImports ?? []
        }
    };
}

export function prepareEliminationInput(
    bundle: LinkedBundle,
    substitutionPublicModuleInputFilePaths: ReadonlySet<string>,
    settings: DeadCodeEliminationSettings | undefined
): EliminationInput {
    return prepareWithEntryRoots(
        bundle,
        rootTargetFilePaths(packageRoots(bundle.rootLayout).entryRoots),
        substitutionPublicModuleInputFilePaths,
        settings
    );
}

type ScheduledLinkedBundle = PackageWithPlan & { readonly linkedBundle: LinkedBundle; };

export function prepareScheduledEliminationInput(
    scheduled: ScheduledLinkedBundle,
    substitutionPublicModuleInputFilePaths: ReadonlySet<string>,
    settings: DeadCodeEliminationSettings | undefined
): EliminationInput {
    const { linkedBundle } = scheduled;
    const rootTargetPaths = rootTargetFilePaths(Object.values(packageRoots(linkedBundle.rootLayout).roots));
    return prepareWithEntryRoots(linkedBundle, rootTargetPaths, substitutionPublicModuleInputFilePaths, settings);
}
