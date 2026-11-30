import path from 'node:path';
import { ts as typescript } from 'ts-morph';
import { declarationCompanionCandidates } from '../common/declaration-companion-paths.ts';
import { bindPublicModuleSurface, type PublicModuleSurface } from '../package-surface/manifest-surface.ts';
import {
    indexBoundPublicModules,
    type PublicModuleIndex
} from '../package-surface/package-surface-index.ts';
import { publicModulesFor } from '../package-surface/public-root-modules.ts';
import { rootInputFilePaths, type RootInputFilePaths } from '../package-surface/root-registry.ts';
import { toRootPackageSpecifier } from '../package-surface/specifier-syntax.ts';
import type { BundleSubstitutionSource } from './linked-bundle.ts';

type BundleContent = BundleSubstitutionSource['contents'][number];

type PublicRootPaths = {
    readonly specifier: string;
    readonly inputFilePaths: RootInputFilePaths;
};

export type PublicRootModule = PublicRootPaths & {
    readonly contents: readonly BundleContent[];
};

type PublicRootModules = {
    readonly modules: readonly PublicRootModule[];
    readonly subpathFallback: boolean;
};

export type SubstitutionSourceIndex = {
    readonly contentBySourcePath: ReadonlyMap<string, BundleContent>;
    readonly exportsOf: (content: BundleContent) => ExportDeclarations;
    readonly publicRootModules: () => PublicRootModules;
    readonly publicSpecifierFor: (inputFilePath: string) => string | undefined;
    readonly rootPaths: ReadonlySet<string>;
    readonly contentsForExport: (source: BundleContent, reExport: RelativeReExport) => readonly BundleContent[];
};

type RelativeModuleSpecifier = `.${string}`;

export type RelativeReExport = { readonly specifier: RelativeModuleSpecifier; };

function isRelativeModuleSpecifier(specifier: string): specifier is RelativeModuleSpecifier {
    return specifier.startsWith('.');
}

function relativeReExport(declaration: Readonly<typescript.ExportDeclaration>): RelativeReExport | undefined {
    const { moduleSpecifier } = declaration;
    if (
        moduleSpecifier === undefined || !typescript.isStringLiteral(moduleSpecifier) ||
        !isRelativeModuleSpecifier(moduleSpecifier.text)
    ) {
        return undefined;
    }
    return { specifier: moduleSpecifier.text };
}

function exportedTargetPath(currentTargetFilePath: string, specifier: string): string {
    return path.posix.normalize(path.posix.join(path.posix.dirname(currentTargetFilePath), specifier));
}

function exportedContents(
    contentByTargetPath: ReadonlyMap<string, BundleContent>,
    currentTargetFilePath: string,
    specifier: RelativeModuleSpecifier
): readonly BundleContent[] {
    const targetPath = exportedTargetPath(currentTargetFilePath, specifier);
    const contents: BundleContent[] = [];
    for (const candidate of [ targetPath, ...declarationCompanionCandidates(targetPath) ]) {
        const content = contentByTargetPath.get(candidate);
        if (content !== undefined) {
            contents.push(content);
        }
    }
    return contents;
}

type NamedReExport = {
    readonly reExport: RelativeReExport;
    readonly sourceExportName: string;
};

type ExportDeclarations = {
    readonly all: readonly RelativeReExport[];
    readonly stars: readonly RelativeReExport[];
    readonly named: ReadonlyMap<string, readonly NamedReExport[]>;
};

type StarExportCollection = { readonly push: (reExport: RelativeReExport) => number; };

function recordExportClause(
    clause: Readonly<NonNullable<typescript.ExportDeclaration['exportClause']>> | undefined,
    reExport: RelativeReExport,
    stars: StarExportCollection,
    named: Readonly<Pick<Map<string, NamedReExport[]>, 'get' | 'set'>>
): void {
    if (clause === undefined) {
        stars.push(reExport);
    } else if (typescript.isNamedExports(clause)) {
        clause.elements.forEach(function (specifier) {
            const exportName = specifier.name.text;
            const sourceExportName = specifier.propertyName?.text ?? exportName;
            const matches = named.get(exportName) ?? [];
            matches.push({ reExport, sourceExportName });
            named.set(exportName, matches);
        });
    }
}

function indexExportDeclarations(content: string): ExportDeclarations {
    const sourceFile = typescript.createSourceFile(content, content, typescript.ScriptTarget.Latest);
    const all: RelativeReExport[] = [];
    const stars: RelativeReExport[] = [];
    const named = new Map<string, NamedReExport[]>();
    sourceFile.statements.forEach(function (statement) {
        if (!typescript.isExportDeclaration(statement)) {
            return;
        }
        const reExport = relativeReExport(statement);
        if (reExport !== undefined) {
            all.push(reExport);
            recordExportClause(statement.exportClause, reExport, stars, named);
        }
    });
    return { all, stars, named };
}

function selectPublicRootModules(
    bundle: BundleSubstitutionSource,
    surface: PublicModuleSurface
): readonly PublicRootPaths[] {
    if (surface.mode === 'files') {
        return [];
    }
    if (surface.mode === 'explicit') {
        return publicModulesFor(bundle.name, surface.modules).map(function ({ specifier, root }) {
            return { specifier, inputFilePaths: rootInputFilePaths(root) };
        });
    }
    return [
        { specifier: bundle.name, inputFilePaths: rootInputFilePaths(surface.defaultRoot) },
        ...Object.values(bundle.roots).map(function (root) {
            return { specifier: toRootPackageSpecifier(bundle.name, root), inputFilePaths: rootInputFilePaths(root) };
        })
    ];
}

function buildPublicRootModules(
    bundle: BundleSubstitutionSource,
    surface: PublicModuleSurface,
    contentBySourcePath: ReadonlyMap<string, BundleContent>
): PublicRootModules {
    const roots = selectPublicRootModules(bundle, surface).toSorted(function (left, right) {
        return left.specifier.length - right.specifier.length;
    });
    return {
        modules: roots.map(function (root) {
            const contents = root.inputFilePaths.flatMap(function (inputFilePath) {
                const content = contentBySourcePath.get(inputFilePath);
                return content === undefined ? [] : [ content ];
            });
            return { ...root, contents };
        }),
        subpathFallback: surface.mode !== 'explicit'
    };
}

function publicModuleReaders(
    bundle: BundleSubstitutionSource,
    contentBySourcePath: ReadonlyMap<string, BundleContent>
): Pick<SubstitutionSourceIndex, 'publicRootModules' | 'publicSpecifierFor'> {
    let surface: PublicModuleSurface | null = null;
    function publicSurface(): PublicModuleSurface {
        surface = surface ?? bindPublicModuleSurface(bundle);
        return surface;
    }
    let publicModules: PublicModuleIndex | null = null;
    let publicRootModules: PublicRootModules | null = null;
    return {
        publicRootModules() {
            publicRootModules = publicRootModules ??
                buildPublicRootModules(bundle, publicSurface(), contentBySourcePath);
            return publicRootModules;
        },
        publicSpecifierFor(inputFilePath) {
            publicModules = publicModules ?? indexBoundPublicModules(bundle, publicSurface());
            return publicModules.specifierByInputFilePath.get(inputFilePath);
        }
    };
}

export function createSubstitutionSourceIndex(bundle: BundleSubstitutionSource): SubstitutionSourceIndex {
    const contentBySourcePath = new Map<string, BundleContent>();
    const contentByTargetPath = new Map<string, BundleContent>();
    for (const content of bundle.contents.toReversed()) {
        const { inputFilePath, targetFilePath } = content.fileDescription;
        const lastPlacement = contentBySourcePath.get(inputFilePath) ?? content;
        contentBySourcePath.set(inputFilePath, lastPlacement);
        if (!contentByTargetPath.has(targetFilePath)) {
            contentByTargetPath.set(targetFilePath, lastPlacement);
        }
    }
    const declarations = new Map<string, ExportDeclarations>();
    return {
        ...publicModuleReaders(bundle, contentBySourcePath),
        contentBySourcePath,
        rootPaths: new Set(Object.values(bundle.roots).flatMap(rootInputFilePaths)),
        exportsOf(content) {
            const filePath = content.fileDescription.inputFilePath;
            const found = declarations.get(filePath) ?? indexExportDeclarations(content.fileDescription.content);
            declarations.set(filePath, found);
            return found;
        },
        contentsForExport(source, { specifier }) {
            return exportedContents(contentByTargetPath, source.fileDescription.targetFilePath, specifier);
        }
    };
}
