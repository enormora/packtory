import path from 'node:path';
import type { PublishedCheckPackage } from '../checks/rule.ts';
import type { AnalyzedBundle } from '../dead-code-eliminator/analyzed-bundle.ts';
import { packageRoots } from '../package-surface/manifest-surface.ts';
import type { InstalledPackageFileManager } from '../common/package-layout.ts';
import type { NodeEngineCompatibilityRule } from '../checks/rules/node-engine-compatibility.ts';
import type { PublishedPackageWithManifest } from '../published-package/published-package.ts';
import { analyzedBundle, versionedBundleWithManifest } from './bundle-fixtures.ts';

type ManifestReadCollector = {
    readonly push: (filePath: string) => unknown;
};

export type EngineCheckInput = Parameters<NodeEngineCompatibilityRule['run']>[0];

function enginePublishedPackage(
    name: string,
    fields: Readonly<Record<string, unknown>>
): PublishedPackageWithManifest {
    return {
        ...versionedBundleWithManifest({ name }),
        packageManifest: { name, version: '1.0.0', ...fields }
    };
}

export function enginePackage(
    bundle: AnalyzedBundle,
    fields: Readonly<Record<string, unknown>>,
    sourceFolder: string
): PublishedCheckPackage {
    return {
        bundle,
        manifestSurface: packageRoots(bundle.rootLayout).manifestSurface,
        publishedPackage: enginePublishedPackage(bundle.name, fields),
        sourceFolder
    };
}

export function engineCheckInput(
    fields: Readonly<Record<string, unknown>>,
    bundle: AnalyzedBundle = analyzedBundle({ name: 'root' })
): EngineCheckInput {
    return {
        packages: new Map([ [ bundle.name, enginePackage(bundle, fields, '/repo/source') ] ]),
        settings: { nodeEngineCompatibility: { enabled: true } }
    };
}

export function engineFileManager(
    manifests: Readonly<Record<string, unknown>>,
    realPaths: Readonly<Record<string, string>>,
    reads: ManifestReadCollector
): InstalledPackageFileManager {
    return {
        async checkReadability(folder) {
            return { isReadable: Object.hasOwn(manifests, folder) || Object.hasOwn(realPaths, folder) };
        },
        async getRealPath(folder) {
            return realPaths[folder] ?? folder;
        },
        async readFile(filePath) {
            reads.push(filePath);
            const manifest = manifests[path.dirname(filePath)];
            if (manifest instanceof Error) {
                throw manifest;
            }
            if (manifest === undefined) {
                throw new Error(`Manifest missing: ${filePath}`);
            }
            return typeof manifest === 'string' ? manifest : JSON.stringify(manifest);
        }
    };
}
