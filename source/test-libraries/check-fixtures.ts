import { fake } from 'sinon';
import type { PublishedCheckPackage } from '../checks/rule.ts';
import type { PackageChecksSettings } from '../configuration/configuration.ts';
import { createCheckRunner, type CheckRunner } from '../checks/check-runner.ts';
import { createAllRules, type AllCheckRules, type CheckRuleDependencies } from '../checks/rules/registry.ts';
import type { AnalyzedBundle } from '../dead-code-eliminator/analyzed-bundle.ts';
import { packageRoots } from '../package-surface/manifest-surface.ts';
import { createFakeFileManager } from './fake-file-manager.ts';
import { assertDefined } from './deep-subset-assertion.ts';
import { analyzedBundle, analyzedBundleResource, versionedBundleWithManifest } from './bundle-fixtures.ts';

type PublishedManifest = PublishedCheckPackage['publishedPackage'];

export function checkBundle(name: string, filePaths: readonly string[]): AnalyzedBundle {
    return analyzedBundle({
        name,
        contents: filePaths.map(function (filePath) {
            return analyzedBundleResource(filePath, { targetFilePath: filePath });
        })
    });
}

export function checkPublishedPackage(
    name: string,
    manifestContent: string,
    files: Readonly<Record<string, string>>
): PublishedManifest {
    return versionedBundleWithManifest({
        name,
        version: '0.0.0',
        manifestFile: { filePath: 'package.json', content: manifestContent },
        contents: Object.entries(files).map(function ([ filePath, content ]) {
            return analyzedBundleResource(filePath, { targetFilePath: filePath, content });
        })
    });
}

export function fakeCheckRuleDependencies(): CheckRuleDependencies {
    return {
        fileManager: createFakeFileManager(),
        analyzePackageResolution: fake.resolves({ kind: 'analyzed', entrypoints: [], problems: [] }),
        summarizeDeclarationIntegrity: fake.returns([])
    };
}

export function fakeCheckRules(): AllCheckRules {
    return createAllRules(fakeCheckRuleDependencies());
}

export function fakeCheckRunner(): CheckRunner {
    return createCheckRunner({ rules: fakeCheckRules() });
}

type EmptyCheckContext = {
    readonly perPackageSettings: ReadonlyMap<string, PackageChecksSettings>;
};

export function emptyCheckContext(): EmptyCheckContext {
    return { perPackageSettings: new Map() };
}

export function publishedCheckPackage(
    bundle: AnalyzedBundle,
    publishedPackage: PublishedManifest
): PublishedCheckPackage {
    return {
        bundle,
        manifestSurface: packageRoots(bundle.rootLayout).manifestSurface,
        publishedPackage,
        sourceFolder: '/source'
    };
}

export function publishedCheckPackages(
    bundles: readonly AnalyzedBundle[],
    manifests: ReadonlyMap<string, PublishedManifest>
): ReadonlyMap<string, PublishedCheckPackage> {
    return new Map(bundles.map(function (bundle) {
        const publishedPackage = manifests.get(bundle.name);
        assertDefined(publishedPackage, `Missing manifest fixture for "${bundle.name}"`);
        return [ bundle.name, publishedCheckPackage(bundle, publishedPackage) ] as const;
    }));
}
