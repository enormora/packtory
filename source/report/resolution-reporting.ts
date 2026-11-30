import { mapValues } from 'remeda';
import { rootEntryFile } from '../common/package-root.ts';
import type { ResourceResolveOptions } from '../resource-resolver/resource-resolve-options.ts';
import type { ProgressBroadcastProvider } from '../progress/progress-broadcaster.ts';
import type { LinkedBundle } from '../linker/linked-bundle.ts';
import type { MainPackageManifest } from '../configuration/package-manifest.ts';
import { packageRoots } from '../package-surface/manifest-surface.ts';
import {
    resolveWorkspaceManifest,
    type ResolvedWorkspaceBundle,
    type WorkspaceInspector
} from './inspectors/inspect-workspace.ts';
import { inspectScanResults, type ScanInspectionInput } from './inspectors/inspect-scan-results.ts';
import { inspectLinkerRewrites } from './inspectors/inspect-linker-rewrites.ts';

type ResolvedBundleReportInput = ResolvedWorkspaceBundle & ScanInspectionInput;

export function reportResolvedBundle(
    provider: ProgressBroadcastProvider,
    bundle: ResolvedBundleReportInput,
    manifest: MainPackageManifest,
    inspectWorkspace: WorkspaceInspector
): void {
    if (provider.hasSubscribers('workspaceCaptured')) {
        const snapshot = inspectWorkspace(
            { ...bundle, roots: packageRoots(bundle.rootLayout).roots },
            resolveWorkspaceManifest(bundle, {
                dependencies: manifest.dependencies,
                peerDependencies: manifest.peerDependencies
            })
        );
        provider.emit('workspaceCaptured', { packageName: bundle.name, snapshot });
    }
    if (provider.hasSubscribers('scanCompleted')) {
        provider.emit('scanCompleted', { packageName: bundle.name, ...inspectScanResults(bundle) });
    }
}

export function reportLinkedBundle(provider: ProgressBroadcastProvider, bundle: LinkedBundle): void {
    if (provider.hasSubscribers('linkingCompleted')) {
        provider.emit('linkingCompleted', { packageName: bundle.name, rewrites: inspectLinkerRewrites(bundle) });
    }
}

export function reportResolvedInputs(
    provider: ProgressBroadcastProvider,
    options: Pick<ResourceResolveOptions, 'name' | 'roots'>
): void {
    if (!provider.hasSubscribers('inputsResolved')) {
        return;
    }
    provider.emit('inputsResolved', {
        packageName: options.name,
        roots: mapValues(options.roots, rootEntryFile<string, string>),
        sourceFileCount: 0,
        siblingVersions: {}
    });
}
