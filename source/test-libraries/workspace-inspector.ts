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
    return inspectWorkspace(bundle, resolveWorkspaceManifest(bundle, manifest));
}
