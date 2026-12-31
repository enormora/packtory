import path from 'node:path';
import type { z } from 'zod/mini';
import {
    resolveInstalledPackage,
    type InstalledPackageFileManager,
    packageManifestPathIn
} from '../../common/package-layout.ts';
import { createWorklist } from '../../common/worklist.ts';
import { compareValues } from '../../common/sort-values.ts';
import type { AnalyzedBundle } from '../../dead-code-eliminator/analyzed-bundle.ts';
import {
    readNodeEngineManifest,
    supportsNodeRange,
    validateNodeRange,
    type NodeEngineManifest
} from '../node-engine-manifest.ts';
import {
    emptyPerPackageSchema,
    enabledOnlyGlobalSchema,
    type PublishedCheckPackage,
    type PublishedCheckRuleDefinition,
    type PublishedRuleRunInput
} from '../rule.ts';

type RuleName = 'nodeEngineCompatibility';
const ruleName: RuleName = 'nodeEngineCompatibility';
type GlobalConfiguration = Readonly<z.infer<typeof enabledOnlyGlobalSchema>>;
type PerPackageConfiguration = Readonly<z.infer<typeof emptyPerPackageSchema>>;
type RunInput = PublishedRuleRunInput<typeof ruleName, GlobalConfiguration>;

export type NodeEngineCompatibilityRule = PublishedCheckRuleDefinition<
    typeof ruleName,
    GlobalConfiguration,
    PerPackageConfiguration
>;
export const nodeEngineCompatibilitySchemas: Pick<
    NodeEngineCompatibilityRule,
    'globalSchema' | 'name' | 'perPackageSchema' | 'requiresPublishedPackages'
> = {
    name: ruleName,
    globalSchema: enabledOnlyGlobalSchema,
    perPackageSchema: emptyPerPackageSchema,
    requiresPublishedPackages: true
};

export type NodeEngineCompatibilityDependencies = {
    readonly fileManager: InstalledPackageFileManager;
};

type InstalledTarget = { readonly kind: 'installed'; readonly fromFolder: string; };
type MissingPublishedTarget = { readonly kind: 'missing-published'; };
type PublishedTarget = { readonly kind: 'published'; readonly node: PublishedNode; };
type DependencyTarget = InstalledTarget | MissingPublishedTarget | PublishedTarget;

type DependencyRequest = {
    readonly name: string;
    readonly chain: readonly string[];
    readonly target: DependencyTarget;
};

type InstalledNode = {
    readonly kind: 'installed';
    readonly identity: string;
    readonly folder: string;
    readonly manifest: unknown;
};

type PublishedNode = {
    readonly kind: 'published';
    readonly identity: `generated:${string}`;
    readonly folder: string;
    readonly bundle: AnalyzedBundle;
    readonly manifest: PublishedCheckPackage['publishedPackage']['packageManifest'];
};

type DependencyNode = InstalledNode | PublishedNode;

function dependencySourceFolders(
    bundle: AnalyzedBundle,
    dependencyName: string,
    sourceFolder: string
): readonly string[] {
    const references = new Set(
        bundle.externalDependencies.get(dependencyName)?.references.map(function (reference) {
            return reference.targetFilePath;
        })
    );
    const folders = bundle.contents.flatMap(function (resource) {
        return references.has(resource.fileDescription.targetFilePath)
            ? path.dirname(resource.fileDescription.inputFilePath)
            : [];
    });
    return folders.length === 0
        ? [ sourceFolder ]
        : Array.from(new Set(folders)).toSorted(compareValues);
}

function generatedNode(entry: PublishedCheckPackage): PublishedNode {
    const { bundle, publishedPackage, sourceFolder } = entry;
    return {
        kind: 'published',
        identity: `generated:${bundle.name}`,
        folder: sourceFolder,
        bundle,
        manifest: publishedPackage.packageManifest
    };
}

function dependencyTargets(
    node: DependencyNode,
    name: string,
    packages: RunInput['packages']
): readonly DependencyTarget[] {
    if (node.kind === 'installed') {
        return [ { kind: 'installed', fromFolder: node.folder } ];
    }

    const { bundle, folder } = node;
    if (bundle.linkedBundleDependencies.has(name)) {
        const entry = packages.get(name);
        if (entry !== undefined) {
            return [ { kind: 'published', node: generatedNode(entry) } ];
        }
        return dependencySourceFolders(bundle, name, folder).map(function () {
            return { kind: 'missing-published' };
        });
    }

    return dependencySourceFolders(bundle, name, folder).map(function (fromFolder) {
        return { kind: 'installed', fromFolder };
    });
}

function dependencyRequests(
    node: DependencyNode,
    manifest: NodeEngineManifest,
    chain: readonly string[],
    packages: RunInput['packages']
): readonly DependencyRequest[] {
    return manifest.requiredDependencyNames.flatMap(function (name) {
        return dependencyTargets(node, name, packages).map(function (target) {
            return { name, chain, target };
        });
    });
}

function engineIssue(rootName: string, chain: readonly string[], message: string): string {
    return `Package "${rootName}" failed Node engine compatibility via ${chain.join(' -> ')}: ${message}`;
}

function findIncompatibleRange(
    rootName: string,
    rootRange: string,
    dependencyRange: string,
    chain: readonly string[]
): readonly string[] {
    const range = validateNodeRange(dependencyRange);
    return supportsNodeRange(rootRange, range)
        ? []
        : [ engineIssue(rootName, chain, `engines.node "${rootRange}" is not a subset of "${range}"`) ];
}

function compareEngine(
    rootName: string,
    rootRange: string,
    dependencyRange: string | undefined,
    chain: readonly string[]
): readonly string[] {
    if (dependencyRange === undefined) {
        return [];
    }
    try {
        return findIncompatibleRange(rootName, rootRange, dependencyRange, chain);
    } catch (error) {
        return [ engineIssue(rootName, chain, String(error)) ];
    }
}

export function createNodeEngineCompatibilityRule(
    dependencies: NodeEngineCompatibilityDependencies
): NodeEngineCompatibilityRule {
    const { fileManager } = dependencies;
    const { readFile: readManifest } = fileManager;

    async function readInstalledNode(
        folder: string,
        nodes: Readonly<Map<string, InstalledNode>>
    ): Promise<InstalledNode> {
        const cached = nodes.get(folder);
        if (cached !== undefined) {
            return cached;
        }
        const content = await readManifest(packageManifestPathIn(folder));
        const node: InstalledNode = {
            kind: 'installed',
            identity: folder,
            folder,
            manifest: JSON.parse(content) as unknown
        };
        nodes.set(folder, node);
        return node;
    }

    async function resolveNode(
        request: DependencyRequest,
        nodes: Readonly<Map<string, InstalledNode>>
    ): Promise<DependencyNode> {
        const { name, target } = request;
        if (target.kind === 'published') {
            return target.node;
        }
        if (target.kind === 'missing-published') {
            throw new Error(`Published package missing for "${name}"`);
        }
        const folder = await resolveInstalledPackage(fileManager, name, target.fromFolder);
        if (folder === undefined) {
            throw new Error(`Required dependency "${name}" is not installed`);
        }
        return readInstalledNode(folder, nodes);
    }

    async function checkTree(
        input: RunInput,
        root: DependencyNode,
        rootName: string,
        rootRange: string
    ): Promise<readonly string[]> {
        const issues: string[] = [];
        const visited = new Set<string>();
        const nodes = new Map<string, InstalledNode>();
        const pending = createWorklist(dependencyRequests(
            root,
            readNodeEngineManifest(root.manifest),
            [ rootName ],
            input.packages
        ));

        async function visitRequiredPackage(request: DependencyRequest): Promise<void> {
            const node = await resolveNode(request, nodes);
            if (visited.has(node.identity)) {
                return;
            }
            visited.add(node.identity);
            const manifest = readNodeEngineManifest(node.manifest);
            const label = manifest.version === undefined ? request.name : `${request.name}@${manifest.version}`;
            const chain = [ ...request.chain, label ];
            issues.push(...compareEngine(rootName, rootRange, manifest.nodeRange, chain));
            pending.scheduleAll(dependencyRequests(node, manifest, chain, input.packages));
        }

        async function visit(request: DependencyRequest): Promise<void> {
            try {
                await visitRequiredPackage(request);
            } catch (error) {
                issues.push(engineIssue(rootName, [ ...request.chain, request.name ], String(error)));
            }
        }

        for (const request of pending) {
            await visit(request);
        }
        return issues;
    }

    async function checkPackage(input: RunInput, entry: PublishedCheckPackage): Promise<readonly string[]> {
        const { bundle: { name }, publishedPackage } = entry;
        const range = publishedPackage.packageManifest.engines?.node;
        if (range === undefined) {
            return [];
        }
        try {
            return await checkTree(input, generatedNode(entry), name, validateNodeRange(range));
        } catch (error) {
            return [ engineIssue(name, [ name ], String(error)) ];
        }
    }

    return {
        ...nodeEngineCompatibilitySchemas,
        async run(input) {
            if (input.settings?.nodeEngineCompatibility?.enabled !== true) {
                return [];
            }
            const packages = Array.from(input.packages.values()).toSorted(function (left, right) {
                return compareValues(left.bundle.name, right.bundle.name);
            });
            const issues: string[] = [];
            for (const entry of packages) {
                issues.push(...await checkPackage(input, entry));
            }
            return issues.toSorted(compareValues);
        }
    };
}
