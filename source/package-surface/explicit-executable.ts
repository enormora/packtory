import { hasShebang, type ShebangScript } from './executable-script.ts';
import { toImportTarget, type ExecutableTargets, type RootFileDescription } from './package-shape.ts';
import type { BoundExplicitSurface } from './manifest-surface.ts';

type ExecutableEntries = NonNullable<BoundExplicitSurface['executables']>;

function executableScriptFor(
    bundleName: string,
    entryName: string,
    root: RootFileDescription
): ShebangScript {
    const { javaScript } = root;
    if (!hasShebang(javaScript)) {
        throw new Error(`Package "${bundleName}" bin "${entryName}" must point to a root with a shebang`);
    }
    return javaScript;
}

function buildEntries(
    bundleName: string,
    executables: ExecutableEntries
): readonly (readonly [string, ExecutableTargets[string]])[] {
    return executables.map(function (entry) {
        const script = executableScriptFor(bundleName, entry.name, entry.root);
        return [ entry.name, toImportTarget(script.targetFilePath) ];
    });
}

export function buildExplicitExecutableField(
    bundleName: string,
    surface: BoundExplicitSurface
): ExecutableTargets | undefined {
    const { executables } = surface;
    if (executables === undefined) {
        return undefined;
    }
    return Object.fromEntries(buildEntries(bundleName, executables));
}
