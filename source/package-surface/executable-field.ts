import { buildExplicitExecutableField } from './explicit-executable.ts';
import { buildImplicitExecutableField } from './implicit-executable.ts';
import type { ManifestSurface } from './manifest-surface.ts';
import type { BundleLike, ExecutableTargets } from './package-shape.ts';

type ExecutableBundle = Pick<BundleLike, 'name' | 'roots'>;

export function buildExecutableField(
    bundle: ExecutableBundle,
    surface: ManifestSurface
): ExecutableTargets | undefined {
    if (surface.mode === 'explicit') {
        return buildExplicitExecutableField(bundle.name, surface);
    }
    return buildImplicitExecutableField(bundle);
}
