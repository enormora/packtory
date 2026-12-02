import type { Node as TypeScriptMorphNode, SourceFile, Statement } from 'ts-morph';
import type { SourceLineResolver } from '../../source-transformation/source-preparation.ts';
import { declarationCompanionCandidates } from '../../common/declaration-companion-paths.ts';
import type {
    ArtifactModuleReference,
    IndexedArtifactReferences
} from '../../dependency-scanner/artifact-module-reference.ts';
import type { SideEffectClassifier } from '../side-effect-classifier.ts';
import type { BindingDescriptor } from './binding-extractor.ts';

type FileBindingSet = {
    readonly inputFilePath: string;
    readonly parsedInputFilePath: string;
    readonly targetFilePath: string;
    readonly bindings: readonly BindingDescriptor[];
};

type SourceFileBindings = FileBindingSet & {
    readonly sourceFile: Readonly<SourceFile>;
    readonly originalLineFor: SourceLineResolver;
};

export type FileBindings = SourceFileBindings & {
    readonly moduleReferences: readonly ArtifactModuleReference[];
};

export type IndexedFileBindings = IndexedArtifactReferences & SourceFileBindings;

export type ClassifiedFileBindings = IndexedFileBindings & {
    readonly effectStatements: ReadonlySet<Statement>;
};

export function classifyFileBindings(
    files: readonly IndexedFileBindings[],
    classifySideEffects: SideEffectClassifier
): readonly ClassifiedFileBindings[] {
    return files.map(function (file) {
        const effectStatements = new Set(
            classifySideEffects(file.sourceFile).map(function (effect) {
                return effect.statement;
            })
        );
        return { ...file, effectStatements };
    });
}

type BoundFile = IndexedArtifactReferences & Pick<FileBindingSet, 'targetFilePath'>;
export type IndexedFileBindingSet = FileBindingSet & IndexedArtifactReferences;

export type DeclarationNodeIndex = {
    readonly runtimeCompanionIdentifiers: ReadonlySet<string>;
    readonly identifiersByNode: ReadonlyMap<TypeScriptMorphNode, readonly string[]>;
    readonly identifiersByFileAndName: ReadonlyMap<string, ReadonlyMap<string, readonly string[]>>;
    readonly identifiersByTargetFileAndName: ReadonlyMap<string, ReadonlyMap<string, readonly string[]>>;
    readonly boundFileByParsedPath: ReadonlyMap<string, BoundFile>;
};

type BindingIdentifiersByName = ReadonlyMap<string, string>;
type DeclarationIdentifiersByName = ReadonlyMap<string, readonly string[]>;
type DeclarationNodeEntry = readonly [TypeScriptMorphNode, readonly string[]];
type FileDeclarationIdentifiers = {
    readonly identifiersByName: DeclarationIdentifiersByName;
    readonly identifiersByNode: readonly DeclarationNodeEntry[];
};

export function bindingIdentifier(filePath: string, name: string): string {
    return `${filePath}::${name}`;
}

export function localBindingIdentifiers(file: FileBindingSet): BindingIdentifiersByName {
    return new Map(file.bindings.map(function (binding) {
        return [ binding.name, bindingIdentifier(file.targetFilePath, binding.name) ];
    }));
}

function bindingIdentifiersByFile(files: readonly FileBindingSet[]): Map<string, BindingIdentifiersByName> {
    return new Map(files.map(function (file) {
        return [ file.targetFilePath, localBindingIdentifiers(file) ];
    }));
}

function bindingIdentifiersByCompanionPath(
    identifiersByFile: ReadonlyMap<string, BindingIdentifiersByName>
): ReadonlyMap<string, BindingIdentifiersByName> {
    return new Map(
        Array.from(identifiersByFile).toReversed().flatMap(function ([ targetFilePath, identifiers ]) {
            return declarationCompanionCandidates(targetFilePath).map(function (companionPath) {
                return [ companionPath, identifiers ] as const;
            });
        })
    );
}

function declarationBindingIdentifiers(
    binding: BindingDescriptor,
    file: FileBindingSet,
    identifiersByCompanionPath: ReadonlyMap<string, BindingIdentifiersByName>
): readonly string[] {
    const companionIdentifier = identifiersByCompanionPath.get(file.targetFilePath)?.get(binding.name);
    return [
        bindingIdentifier(file.targetFilePath, binding.name),
        ...companionIdentifier === undefined ? [] : [ companionIdentifier ]
    ];
}

function bindingIdentifiersForFile(
    file: FileBindingSet,
    identifiersByCompanionPath: ReadonlyMap<string, BindingIdentifiersByName>
): FileDeclarationIdentifiers {
    const identifiersByName = new Map<string, readonly string[]>();
    const identifiersByNode: DeclarationNodeEntry[] = [];
    for (const binding of file.bindings) {
        const bindingIdentifiers = declarationBindingIdentifiers(binding, file, identifiersByCompanionPath);
        identifiersByNode.push([ binding.declarationNode, bindingIdentifiers ]);
        identifiersByName.set(binding.name, bindingIdentifiers);
    }
    return { identifiersByName, identifiersByNode };
}

function parsedDeclarationInputFilePaths(file: FileBindingSet): readonly string[] {
    return file.bindings.map(function (binding) {
        return binding.declarationNode.getSourceFile().getFilePath();
    });
}

function parsedPathsForTarget(file: FileBindingSet): readonly string[] {
    return [
        file.parsedInputFilePath,
        ...parsedDeclarationInputFilePaths(file)
    ];
}

export function buildDeclarationNodeIndex(
    files: readonly IndexedFileBindingSet[]
): DeclarationNodeIndex {
    const index = {
        identifiersByNode: new Map<TypeScriptMorphNode, readonly string[]>(),
        identifiersByFileAndName: new Map<string, DeclarationIdentifiersByName>(),
        identifiersByTargetFileAndName: new Map<string, DeclarationIdentifiersByName>(),
        boundFileByParsedPath: new Map<string, BoundFile>()
    };
    const identifiersByCompanionPath = bindingIdentifiersByCompanionPath(bindingIdentifiersByFile(files));

    function addFilePathEntries(file: IndexedFileBindingSet, identifiersByName: DeclarationIdentifiersByName): void {
        index.identifiersByFileAndName.set(file.inputFilePath, identifiersByName);
        index.identifiersByFileAndName.set(file.parsedInputFilePath, identifiersByName);
        index.identifiersByFileAndName.set(file.targetFilePath, identifiersByName);
        index.identifiersByTargetFileAndName.set(file.targetFilePath, identifiersByName);
        for (const parsedPath of parsedPathsForTarget(file)) {
            index.identifiersByFileAndName.set(parsedPath, identifiersByName);
            index.boundFileByParsedPath.set(parsedPath, file);
        }
    }

    function addFileDeclarationIdentifiers(file: IndexedFileBindingSet): void {
        const { identifiersByName, identifiersByNode: nodeIdentifiers } = bindingIdentifiersForFile(
            file,
            identifiersByCompanionPath
        );
        for (const [ node, bindingIdentifiers ] of nodeIdentifiers) {
            index.identifiersByNode.set(node, bindingIdentifiers);
        }
        addFilePathEntries(file, identifiersByName);
    }

    for (const file of files) {
        addFileDeclarationIdentifiers(file);
    }
    return {
        ...index,
        runtimeCompanionIdentifiers: new Set(
            Array.from(index.identifiersByNode.values()).flatMap(function (identifiers) {
                return identifiers.slice(1);
            })
        )
    };
}

export function buildNodeByIdentifier(files: readonly FileBindingSet[]): Map<string, TypeScriptMorphNode> {
    const map = new Map<string, TypeScriptMorphNode>();
    for (const file of files) {
        for (const binding of file.bindings) {
            map.set(bindingIdentifier(file.targetFilePath, binding.name), binding.referenceNode);
        }
    }
    return map;
}
