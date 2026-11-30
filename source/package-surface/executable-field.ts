import { buildExplicitExecutableField } from './explicit-executable.ts';
import { buildImplicitExecutableField } from './implicit-executable.ts';
import type { PackageRootLayout } from './manifest-surface.ts';
import type { ExecutableTargets } from './package-shape.ts';

type ExecutableBundle = { readonly name: string; readonly rootLayout: PackageRootLayout; };

export function buildExecutableField(bundle: ExecutableBundle): ExecutableTargets | undefined {
    const { manifestSurface: surface, roots } = bundle.rootLayout;
    if (surface.mode === 'explicit') {
        return buildExplicitExecutableField(bundle.name, surface);
    }
    return buildImplicitExecutableField({ name: bundle.name, roots });
}
