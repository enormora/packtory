import type { ResolvedBundle, RootFileDescription } from '../resource-resolver/resolved-bundle.ts';
import { packageRoots, type SurfaceSource } from './manifest-surface.ts';

type DeclaredRoots = Pick<SurfaceSource<RootFileDescription>, 'roots' | 'surface'>;

export type BundleWithDeclaredRoots<TBundle> = DeclaredRoots & Pick<TBundle, Exclude<keyof TBundle, 'rootLayout'>>;

export function exposeDeclaredRoots<TBundle extends Pick<ResolvedBundle, 'rootLayout'>>(
    boundBundle: TBundle
): BundleWithDeclaredRoots<TBundle> {
    const { rootLayout, ...bundle } = boundBundle;
    const { roots, declaredSurface } = packageRoots(rootLayout);
    return { ...bundle, roots, surface: declaredSurface };
}
