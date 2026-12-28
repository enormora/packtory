import { createWorklist } from '../common/worklist.ts';
import type {
    AnalyzedBundle,
    BundleSymbolInspection,
    InspectedSymbol,
    SymbolDecision,
    SymbolRetentionChain,
    SymbolSeedStep
} from './analyzed-bundle.ts';
import type { LoadedResource } from './loaded-resource.ts';
import { bindingIdentifier } from './reachability/binding-identifier.ts';
import type { RetentionPass, RetentionSeed, SymbolRetentionTrace } from './trace.ts';

export type SymbolLocation = {
    readonly identifier: string;
    readonly targetFilePath: string;
    readonly name: string;
    readonly line: number;
    readonly kind: string;
};

export function locateSymbols(loaded: readonly LoadedResource[]): readonly SymbolLocation[] {
    return loaded.flatMap(function (entry) {
        if (entry.sourceFile === undefined) {
            return [];
        }
        const { targetFilePath } = entry.resource.fileDescription;
        return entry.bindings.map(function ({ name, declarationNode }) {
            return {
                identifier: bindingIdentifier(targetFilePath, name),
                targetFilePath,
                name,
                line: declarationNode.getStartLineNumber(),
                kind: declarationNode.getKindName()
            };
        });
    });
}

type PackageRetention = SymbolRetentionTrace & {
    readonly pathsForPackage: (bundleName: string) => ReadonlyMap<string, SymbolRetentionChain>;
};

type RetentionPaths = Readonly<Pick<Map<string, SymbolRetentionChain>, 'get' | 'set'>>;
type ProvenBinding = readonly [binding: string, chain: SymbolRetentionChain];

function accumulatePaths(
    paths: RetentionPaths,
    seeds: ReadonlySet<string>,
    references: ReadonlyMap<string, ReadonlySet<string>>
): void {
    const pending = createWorklist<ProvenBinding>(
        seeds.values().flatMap(function (binding) {
            const chain = paths.get(binding);
            return chain === undefined ? [] : [ [ binding, chain ] as const ];
        })
    );
    for (const [ source, path ] of pending) {
        references.get(source)?.forEach(function (target) {
            const chain: SymbolRetentionChain = [
                ...path,
                { binding: target, reason: 'identifier-reference', consumerPackage: undefined }
            ];
            paths.set(target, chain);
            pending.schedule([ target, chain ]);
        });
    }
}

function createPass(paths: RetentionPaths, seeds: ReadonlySet<string>): RetentionPass {
    const references = new Map<string, Set<string>>();
    return {
        recordReference(source, target) {
            const targets = references.get(source) ?? new Set<string>();
            targets.add(target);
            references.set(source, targets);
        },
        complete() {
            accumulatePaths(paths, seeds, references);
        }
    };
}

function seedStep(seed: RetentionSeed): SymbolSeedStep {
    const binding = seed.bindingIdentifier;
    return seed.type === 'local-seed-added'
        ? { binding, reason: seed.reason, consumerPackage: undefined }
        : { binding, reason: seed.reason, consumerPackage: seed.sourceBundleName };
}

export function createSymbolRetention(): PackageRetention {
    const packages = new Map<string, Map<string, SymbolRetentionChain>>();

    function pathsForPackage(bundleName: string): Map<string, SymbolRetentionChain> {
        const paths = packages.get(bundleName) ?? new Map<string, SymbolRetentionChain>();
        packages.set(bundleName, paths);
        return paths;
    }

    return {
        pathsForPackage,
        recordSeed(seed) {
            const step = seedStep(seed);
            pathsForPackage(seed.bundleName).set(step.binding, [ step ]);
        },
        beginPass(bundleName, seeds) {
            return createPass(pathsForPackage(bundleName), seeds);
        }
    };
}

type AnalyzedResources = ReadonlyMap<string, AnalyzedBundle['contents'][number]>;

const disabledDecision = { decision: 'kept', reason: 'dead-code-elimination-disabled' } as const;
const reachableDecision = { decision: 'kept', reason: 'reachable' } as const;
const unreachableDecision = { decision: 'removed', reason: 'unreachable' } as const;

function decideSymbol(location: SymbolLocation, resources: AnalyzedResources | undefined): SymbolDecision {
    if (resources === undefined) {
        return disabledDecision;
    }
    return resources.get(location.targetFilePath)?.analysis.survivingBindings.has(location.name) === true
        ? reachableDecision
        : unreachableDecision;
}

function compareSymbols(left: InspectedSymbol, right: InspectedSymbol): number {
    const pathComparison = left.packagePath.localeCompare(right.packagePath);
    if (pathComparison !== 0) {
        return pathComparison;
    }
    return left.name.localeCompare(right.name);
}

export function inspectBundleSymbols(
    transformationsEnabled: boolean,
    locations: readonly SymbolLocation[],
    analyzed: AnalyzedBundle,
    paths: ReadonlyMap<string, SymbolRetentionChain>
): BundleSymbolInspection {
    const resources = transformationsEnabled
        ? new Map(analyzed.contents.map(function (resource) {
            return [ resource.fileDescription.targetFilePath, resource ];
        }))
        : undefined;
    return {
        bundle: analyzed,
        symbols: locations
            .map(function (location): InspectedSymbol {
                return {
                    packagePath: `./${location.targetFilePath}`,
                    name: location.name,
                    line: location.line,
                    kind: location.kind,
                    ...decideSymbol(location, resources),
                    chain: paths.get(location.identifier) ?? []
                };
            })
            .toSorted(compareSymbols)
    };
}
