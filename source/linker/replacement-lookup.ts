import {
    declarationCompanionCandidates,
    findDeclarationCompanionCandidates,
    isDeclarationCompanionFilePath
} from '../common/declaration-companion-paths.ts';
import { breadthFirstClosure } from '../directed-graph/breadth-first-closure.ts';
import { indexPublicModules } from '../package-surface/package-surface-index.ts';
import type { BundleSubstitutionSource } from './linked-bundle.ts';
import {
    createSubstitutionSourceIndex,
    type PublicRootModule,
    type RelativeReExport,
    type SubstitutionSourceIndex
} from './substitution-source-index.ts';

export type ImportPathReplacement = {
    readonly emittedSpecifier: string;
    readonly packageName: string;
};

export type ImportPathReplacementRequest = {
    readonly inputFilePath: string;
    readonly requiredExportNames: ReadonlySet<string>;
    readonly requiresNamespaceExport: boolean;
};

export type Replacements = {
    readonly importPathReplacements: ReadonlyMap<string, ImportPathReplacement>;
    readonly substitutedInputFilePathsByPackageName: ReadonlyMap<string, ReadonlySet<string>>;
};

type ReplacementMatch = {
    readonly bundle: BundleSubstitutionSource;
    readonly replacement: ImportPathReplacement;
};

type DependencyModules = {
    readonly bundle: BundleSubstitutionSource;
    readonly specifierByInputFilePath: ReadonlyMap<string, string>;
};

export function ownsSourcePath(file: string, bundle: BundleSubstitutionSource): boolean {
    return bundle.contents.some(function (content) {
        return content.fileDescription.inputFilePath === file;
    });
}

function needsImportReplacement(file: string): boolean {
    return !file.endsWith('.map');
}

type BundleContent = BundleSubstitutionSource['contents'][number];

type ExportState = {
    readonly content: BundleContent;
    readonly exportName: string | undefined;
};

type ExportStateFor = (content: BundleContent, exportName: ExportState['exportName']) => ExportState;

function createExportStateIndex(): ExportStateFor {
    const statesByContent = new Map<BundleContent, Map<ExportState['exportName'], ExportState>>();
    return function (content, exportName) {
        const states = statesByContent.get(content) ?? new Map<ExportState['exportName'], ExportState>();
        const known = states.get(exportName);
        if (known !== undefined) {
            return known;
        }
        const state = { content, exportName };
        states.set(exportName, state);
        statesByContent.set(content, states);
        return state;
    };
}

function exportedStateNames(
    lookup: SubstitutionSourceIndex,
    state: ExportState,
    stateFor: ExportStateFor
): readonly ExportState[] {
    const { content, exportName } = state;
    function follow(reExport: RelativeReExport, name: ExportState['exportName']): readonly ExportState[] {
        return lookup.contentsForExport(content, reExport).map(function (target) {
            return stateFor(target, name);
        });
    }

    const { stars, named } = lookup.exportsOf(content);
    const matchingStars = exportName === 'default' ? [] : stars;
    const matchingNamed = exportName === undefined ? [] : named.get(exportName) ?? [];
    return [
        ...matchingStars.flatMap(function (reExport) {
            return follow(reExport, exportName);
        }),
        ...matchingNamed.flatMap(function ({ reExport, sourceExportName }) {
            return follow(reExport, sourceExportName);
        })
    ];
}

function publicModuleCanExport(
    rootContents: readonly BundleContent[],
    lookup: SubstitutionSourceIndex,
    request: ImportPathReplacementRequest,
    exportName: string | undefined
): boolean {
    const stateFor = createExportStateIndex();
    const closure = breadthFirstClosure(
        rootContents.map(function (content) {
            return stateFor(content, exportName);
        }),
        function (state) {
            return exportedStateNames(lookup, state, stateFor);
        },
        undefined,
        undefined
    );
    return closure.values().some(function ({ content }) {
        return content.fileDescription.inputFilePath === request.inputFilePath;
    });
}

function publicModuleReachesSourceFile(
    rootContents: readonly BundleContent[],
    lookup: SubstitutionSourceIndex,
    request: ImportPathReplacementRequest
): boolean {
    const closure = breadthFirstClosure(
        rootContents,
        function (content) {
            return lookup.exportsOf(content).all.flatMap(function (declaration) {
                return lookup.contentsForExport(content, declaration);
            });
        },
        undefined,
        undefined
    );
    return closure.values().some(function (content) {
        return content.fileDescription.inputFilePath === request.inputFilePath;
    });
}

function publicModuleCanSatisfyRequest(
    module: PublicRootModule,
    lookup: SubstitutionSourceIndex,
    request: ImportPathReplacementRequest
): boolean {
    if (module.inputFilePaths.includes(request.inputFilePath)) {
        return true;
    }
    if (request.requiredExportNames.size === 0 && !request.requiresNamespaceExport) {
        return publicModuleReachesSourceFile(module.contents, lookup, request);
    }
    return request.requiredExportNames.values().every(function (exportName) {
        return publicModuleCanExport(module.contents, lookup, request, exportName);
    }) && (!request.requiresNamespaceExport ||
        publicModuleCanExport(module.contents, lookup, request, undefined));
}

function matchingPublicModuleSpecifier(
    modules: readonly PublicRootModule[],
    lookup: SubstitutionSourceIndex,
    request: ImportPathReplacementRequest
): string | undefined {
    return modules
        .find(function (module) {
            return publicModuleCanSatisfyRequest(module, lookup, request);
        })
        ?.specifier;
}

function getExistingPublicModuleSpecifierForSourcePath(
    lookup: SubstitutionSourceIndex,
    request: ImportPathReplacementRequest
): string | undefined {
    const { modules, subpathFallback } = lookup.publicRootModules();
    return matchingPublicModuleSpecifier(modules, lookup, request) ??
        (subpathFallback ? lookup.publicSpecifierFor(request.inputFilePath) : undefined);
}

function findReplacementInBundles(
    request: ImportPathReplacementRequest,
    bundles: readonly PeerModules[]
): ReplacementMatch | undefined {
    const candidates = bundles.filter(function ({ lookup }) {
        return lookup.contentBySourcePath.has(request.inputFilePath) || lookup.rootPaths.has(request.inputFilePath);
    });
    for (const { bundle, lookup } of candidates) {
        const targetPath = getExistingPublicModuleSpecifierForSourcePath(lookup, request);
        if (targetPath !== undefined) {
            return {
                bundle,
                replacement: {
                    emittedSpecifier: targetPath,
                    packageName: bundle.name
                }
            };
        }
        if (needsImportReplacement(request.inputFilePath) && ownsSourcePath(request.inputFilePath, bundle)) {
            throw new Error(
                `Package "${bundle.name}" does not expose "${request.inputFilePath}" for cross-package substitution`
            );
        }
    }

    return undefined;
}

function findReplacement(
    request: ImportPathReplacementRequest,
    dependencyModules: readonly DependencyModules[],
    bundlePeerDependencies: readonly PeerModules[]
): ReplacementMatch | undefined {
    for (const { bundle, specifierByInputFilePath } of dependencyModules) {
        const emittedSpecifier = specifierByInputFilePath.get(request.inputFilePath);
        if (emittedSpecifier !== undefined) {
            return { bundle, replacement: { emittedSpecifier, packageName: bundle.name } };
        }
    }
    return findReplacementInBundles(request, bundlePeerDependencies);
}

function withSubstitutedSourcePath(
    substitutedInputFilePathsByPackageName: ReadonlyMap<string, ReadonlySet<string>>,
    packageName: string,
    file: string
): ReadonlyMap<string, ReadonlySet<string>> {
    const existing = substitutedInputFilePathsByPackageName.get(packageName) ?? [];
    const updated = new Map(substitutedInputFilePathsByPackageName);
    updated.set(packageName, new Set([ ...existing, file ]));
    return updated;
}

function contentWithInputFilePath(
    bundle: BundleSubstitutionSource,
    inputFilePath: string
): BundleSubstitutionSource['contents'][number] | undefined {
    return bundle.contents.find(function (content) {
        return content.fileDescription.inputFilePath === inputFilePath;
    });
}

function runtimeInputFilePathForDeclaration(
    bundle: BundleSubstitutionSource,
    declarationContent: BundleSubstitutionSource['contents'][number]
): string | undefined {
    const runtimeContent = bundle.contents.find(function (content) {
        const candidates: readonly string[] = declarationCompanionCandidates(content.fileDescription.targetFilePath);
        return candidates.includes(declarationContent.fileDescription.targetFilePath);
    });
    return runtimeContent?.fileDescription.inputFilePath;
}

function substitutedInputFilePathsFor(
    bundle: BundleSubstitutionSource,
    file: string
): readonly string[] {
    const content = contentWithInputFilePath(bundle, file);
    if (content === undefined || !isDeclarationCompanionFilePath(content.fileDescription.targetFilePath)) {
        return findDeclarationCompanionCandidates(file) === undefined
            ? []
            : [
                file
            ];
    }

    const runtimeInputFilePath = runtimeInputFilePathForDeclaration(bundle, content);
    if (runtimeInputFilePath === undefined) {
        return [
            file
        ];
    }

    return [
        runtimeInputFilePath,
        file
    ];
}

function withSubstitutedSourcePaths(
    substitutedInputFilePathsByPackageName: ReadonlyMap<string, ReadonlySet<string>>,
    match: ReplacementMatch,
    request: ImportPathReplacementRequest
): ReadonlyMap<string, ReadonlySet<string>> {
    let updated = substitutedInputFilePathsByPackageName;
    for (const inputFilePath of substitutedInputFilePathsFor(match.bundle, request.inputFilePath)) {
        updated = withSubstitutedSourcePath(updated, match.replacement.packageName, inputFilePath);
    }
    return updated;
}

function findPathReplacements(
    requests: readonly ImportPathReplacementRequest[],
    dependencyModules: readonly DependencyModules[],
    bundlePeerDependencies: readonly PeerModules[]
): Replacements {
    const importPathReplacements = new Map<string, ImportPathReplacement>();
    let substitutedInputFilePathsByPackageName: ReadonlyMap<string, ReadonlySet<string>> = new Map();

    function recordReplacement(match: ReplacementMatch, request: ImportPathReplacementRequest): void {
        importPathReplacements.set(request.inputFilePath, match.replacement);
        substitutedInputFilePathsByPackageName = withSubstitutedSourcePaths(
            substitutedInputFilePathsByPackageName,
            match,
            request
        );
    }

    for (const request of requests) {
        const replacement = findReplacement(request, dependencyModules, bundlePeerDependencies);
        if (replacement !== undefined) {
            recordReplacement(replacement, request);
        }
    }

    return {
        importPathReplacements,
        substitutedInputFilePathsByPackageName
    };
}

type PeerModules = {
    readonly bundle: BundleSubstitutionSource;
    readonly lookup: SubstitutionSourceIndex;
};

export function createPathReplacementLookup(
    bundleDependencies: readonly BundleSubstitutionSource[],
    bundlePeerDependencies: readonly BundleSubstitutionSource[]
): (requests: readonly ImportPathReplacementRequest[]) => Replacements {
    const dependencyModules = bundleDependencies.map(function indexDependencyModules(bundle) {
        return { bundle, specifierByInputFilePath: indexPublicModules(bundle).specifierByInputFilePath };
    });
    const peerModules = bundlePeerDependencies.map(function (bundle) {
        return { bundle, lookup: createSubstitutionSourceIndex(bundle) };
    });
    return function (requests) {
        return findPathReplacements(requests, dependencyModules, peerModules);
    };
}
