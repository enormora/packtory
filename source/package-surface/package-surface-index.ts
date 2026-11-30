import type { Except } from 'type-fest';
import {
    declarationCompanionCandidates
} from '../common/declaration-companion-paths.ts';
import {
    packageRoots,
    type BoundImplicitSurface,
    type PackageRootLayout,
    type PublicModuleSurface
} from './manifest-surface.ts';
import type { BundleLike } from './package-shape.ts';
import { publicModulesFor, type BoundModuleExports } from './public-root-modules.ts';
import { type RootInputFilePaths, rootInputFilePaths } from './root-registry.ts';
import { toPackageSpecifier, toRootPackageSpecifier } from './specifier-syntax.ts';

export type PublicModuleIndex = {
    readonly inputFilePathBySpecifier: ReadonlyMap<string, string>;
    readonly specifierByInputFilePath: ReadonlyMap<string, string>;
};

type ModuleIndexPackage = Pick<BundleLike, 'contents' | 'name' | 'roots'>;

type PublicModuleIndexBuilder = {
    readonly build: () => PublicModuleIndex;
    readonly recordFirstIndexedPublicSpecifier: (specifier: string, inputFilePaths: RootInputFilePaths) => void;
    readonly recordShortestIndexedPublicSpecifier: (specifier: string, inputFilePaths: RootInputFilePaths) => void;
    readonly recordCompanionSpecifier: (inputFilePath: string, specifier: string) => void;
};

function createPublicModuleIndexBuilder(): PublicModuleIndexBuilder {
    const inputFilePathBySpecifier = new Map<string, string>();
    const specifierByInputFilePath = new Map<string, string>();

    function recordSourceFileSpecifier(inputFilePath: string, candidateSpecifier: string): void {
        const currentSpecifier = specifierByInputFilePath.get(inputFilePath);
        if (currentSpecifier === undefined) {
            specifierByInputFilePath.set(inputFilePath, candidateSpecifier);
        }
    }

    function recordShortestSourceFileSpecifier(inputFilePath: string, candidateSpecifier: string): void {
        const currentSpecifier = specifierByInputFilePath.get(inputFilePath);
        if (currentSpecifier === undefined || candidateSpecifier.length < currentSpecifier.length) {
            specifierByInputFilePath.set(inputFilePath, candidateSpecifier);
        }
    }

    function recordPublicInputFilePath(specifier: string, [ inputFilePath ]: RootInputFilePaths): void {
        if (!inputFilePathBySpecifier.has(specifier)) {
            inputFilePathBySpecifier.set(specifier, inputFilePath);
        }
    }

    return {
        build() {
            return { inputFilePathBySpecifier, specifierByInputFilePath };
        },
        recordFirstIndexedPublicSpecifier(specifier, inputFilePaths) {
            for (const inputFilePath of inputFilePaths) {
                recordSourceFileSpecifier(inputFilePath, specifier);
            }
            recordPublicInputFilePath(specifier, inputFilePaths);
        },
        recordShortestIndexedPublicSpecifier(specifier, inputFilePaths) {
            for (const inputFilePath of inputFilePaths) {
                recordShortestSourceFileSpecifier(inputFilePath, specifier);
            }
            recordPublicInputFilePath(specifier, inputFilePaths);
        },
        recordCompanionSpecifier: recordSourceFileSpecifier
    };
}

function indexExplicitPublicModules(
    packageName: string,
    modules: BoundModuleExports<BundleLike['roots'][string]> | undefined
): PublicModuleIndex {
    const publicModuleIndex = createPublicModuleIndexBuilder();
    for (const { root, specifier } of publicModulesFor(packageName, modules)) {
        publicModuleIndex.recordShortestIndexedPublicSpecifier(specifier, rootInputFilePaths(root));
    }

    return publicModuleIndex.build();
}

function declarationCompanionSpecifiers(bundle: ModuleIndexPackage): ReadonlyMap<string, string> {
    const specifiers = new Map<string, string>();
    for (const entry of bundle.contents) {
        const { targetFilePath } = entry.fileDescription;
        for (const candidate of declarationCompanionCandidates(targetFilePath)) {
            if (!specifiers.has(candidate)) {
                specifiers.set(candidate, toPackageSpecifier(bundle.name, `./${targetFilePath}`));
            }
        }
    }
    return specifiers;
}

function recordImplicitRootModules(
    bundle: ModuleIndexPackage,
    surface: BoundImplicitSurface,
    publicModuleIndex: PublicModuleIndexBuilder
): void {
    const { defaultRoot } = surface;
    publicModuleIndex.recordFirstIndexedPublicSpecifier(bundle.name, rootInputFilePaths(defaultRoot));
    for (const root of Object.values(bundle.roots)) {
        if (root !== defaultRoot) {
            publicModuleIndex.recordFirstIndexedPublicSpecifier(
                toRootPackageSpecifier(bundle.name, root),
                rootInputFilePaths(root)
            );
        }
    }
}

function recordImplicitContentModule(
    bundle: ModuleIndexPackage,
    publicModuleIndex: PublicModuleIndexBuilder,
    companionSpecifiers: ReadonlyMap<string, string>,
    entry: ModuleIndexPackage['contents'][number]
): void {
    const { inputFilePath, targetFilePath } = entry.fileDescription;
    const companionSpecifier = companionSpecifiers.get(targetFilePath);
    if (companionSpecifier === undefined) {
        publicModuleIndex.recordFirstIndexedPublicSpecifier(
            toPackageSpecifier(bundle.name, `./${targetFilePath}`),
            [ inputFilePath ]
        );
    } else {
        publicModuleIndex.recordCompanionSpecifier(inputFilePath, companionSpecifier);
    }
}

function indexImplicitPublicModules(bundle: ModuleIndexPackage, surface: BoundImplicitSurface): PublicModuleIndex {
    const publicModuleIndex = createPublicModuleIndexBuilder();

    recordImplicitRootModules(bundle, surface, publicModuleIndex);
    const companionSpecifiers = declarationCompanionSpecifiers(bundle);
    for (const entry of bundle.contents) {
        recordImplicitContentModule(bundle, publicModuleIndex, companionSpecifiers, entry);
    }

    return publicModuleIndex.build();
}

export function indexBoundPublicModules(bundle: ModuleIndexPackage, surface: PublicModuleSurface): PublicModuleIndex {
    if (surface.mode === 'files') {
        const index = createPublicModuleIndexBuilder();
        for (const { fileDescription } of bundle.contents) {
            index.recordFirstIndexedPublicSpecifier(
                toPackageSpecifier(bundle.name, `./${fileDescription.targetFilePath}`),
                [ fileDescription.inputFilePath ]
            );
        }
        return index.build();
    }
    if (surface.mode === 'implicit') {
        return indexImplicitPublicModules(bundle, surface);
    }

    return indexExplicitPublicModules(bundle.name, surface.modules);
}

export function indexPublicModules(
    bundle: Except<ModuleIndexPackage, 'roots'> & { readonly rootLayout: PackageRootLayout; }
): PublicModuleIndex {
    const { roots, manifestSurface } = packageRoots(bundle.rootLayout);
    return indexBoundPublicModules({ name: bundle.name, contents: bundle.contents, roots }, manifestSurface);
}
