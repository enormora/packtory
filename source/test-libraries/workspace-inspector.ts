import { packageRoots } from '../package-surface/manifest-surface.ts';
import {
    createWorkspaceInspector,
    resolveWorkspaceManifest,
    type ResolvedWorkspaceBundle,
    type WorkspaceDependencies,
    type WorkspaceSnapshot
} from '../report/inspectors/inspect-workspace.ts';
import { createProject } from './typescript-project.ts';

export const inspectWorkspace = createWorkspaceInspector(createProject);

export function inspectResolvedWorkspace(
    bundle: ResolvedWorkspaceBundle,
    manifest: WorkspaceDependencies
): WorkspaceSnapshot {
    return inspectWorkspace(
        { ...bundle, roots: packageRoots(bundle.rootLayout).roots },
        resolveWorkspaceManifest(bundle, manifest)
    );
}
