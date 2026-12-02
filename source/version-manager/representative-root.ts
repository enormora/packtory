import type { ManifestSurface } from '../package-surface/manifest-surface.ts';
import type { RootFileDescription } from '../resource-resolver/resolved-bundle.ts';

export function resolveRepresentativeRoot(
    surface: ManifestSurface<RootFileDescription>
): RootFileDescription | undefined {
    if (surface.mode === 'files') {
        return undefined;
    }
    if (surface.mode === 'implicit') {
        return surface.defaultRoot;
    }

    const [ representative ] = surface.modules ?? surface.executables;
    return representative.root;
}
