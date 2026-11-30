import { isDefined, pickBy } from 'remeda';
import type { FileDescription, TransferableFileDescription } from '../file-manager/file-description.ts';
import type { AnalyzedBundle } from '../dead-code-eliminator/analyzed-bundle.ts';
import { buildExecutableField } from '../package-surface/executable-field.ts';
import { buildExportsField } from '../package-surface/export-map.ts';
import { packageRoots, type ManifestSurface } from '../package-surface/manifest-surface.ts';
import type { ExecutableTargets, ExportsField } from '../package-surface/package-shape.ts';
import { resolveRepresentativeRoot } from './representative-root.ts';
import type { ImportsField } from './imports/imports-key-matcher.ts';

type OptionalFields = {
    readonly executableField?: ExecutableTargets;
    readonly importsField?: ImportsField;
    readonly typesMainFile?: FileDescription | TransferableFileDescription;
};

type OptionalVersionedBundleFieldsInput = {
    readonly importsField: ImportsField | undefined;
    readonly executableField: ExecutableTargets | undefined;
    readonly typesMainFile: FileDescription | TransferableFileDescription | undefined;
};

export function buildOptionalVersionedBundleFields(input: OptionalVersionedBundleFieldsInput): OptionalFields {
    const { importsField, executableField, typesMainFile } = input;

    return pickBy({ importsField, executableField, typesMainFile }, isDefined);
}

type BundleEntryFields = {
    readonly manifestSurface: ManifestSurface;
    readonly exportsField: ExportsField;
    readonly executableField: ExecutableTargets | undefined;
    readonly representativeRoot: ReturnType<typeof resolveRepresentativeRoot>;
};

export function buildBundleEntryFields(
    bundle: AnalyzedBundle,
    substitutionPublicModuleSourcePaths: ReadonlySet<string>
): BundleEntryFields {
    const { roots, manifestSurface } = packageRoots(bundle.rootLayout);
    const entryBundle = { ...bundle, roots };
    return {
        manifestSurface,
        exportsField: buildExportsField(entryBundle, manifestSurface, substitutionPublicModuleSourcePaths),
        executableField: buildExecutableField(entryBundle, manifestSurface),
        representativeRoot: resolveRepresentativeRoot(manifestSurface)
    };
}
