import { hasShebang, type ShebangScript } from './executable-script.ts';
import { toImportTarget, type BundleLike, type ExecutableTargets } from './package-shape.ts';

type ImplicitExecutableBundle = Pick<BundleLike, 'name' | 'roots'>;

function unscopedPackageName(packageName: string): string {
    return packageName.replace(/^@[^/]+\//u, '');
}

function findExecutableShebangFile(bundle: ImplicitExecutableBundle): ShebangScript | undefined {
    const scripts = Object
        .values(bundle.roots)
        .values()
        .map(function ({ javaScript }) {
            return javaScript?.isExecutable === true ? javaScript : undefined;
        })
        .filter(hasShebang);
    const [ executable, duplicate ] = scripts;
    if (duplicate !== undefined) {
        const message = `Package "${bundle.name}" has multiple executable shebang roots; ` +
            'declare packageInterface.executables explicitly';
        throw new Error(message);
    }
    return executable;
}

export function buildImplicitExecutableField(bundle: ImplicitExecutableBundle): ExecutableTargets | undefined {
    const executable = findExecutableShebangFile(bundle);
    if (executable === undefined) {
        return undefined;
    }

    return { [unscopedPackageName(bundle.name)]: toImportTarget(executable.targetFilePath) };
}
