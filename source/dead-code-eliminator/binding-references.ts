import {
    SyntaxKind,
    type Node as TypeScriptMorphNodeType,
    type Identifier,
    type VariableDeclaration,
    type FunctionDeclaration,
    type SourceFile,
    type ts
} from 'ts-morph';

type BindingReferenceAnalysis = {
    readonly entries: readonly BindingReference[];
    readonly targets: readonly TypeScriptMorphNodeType[];
};

type BindingReferences = WeakMap<ts.FunctionDeclaration | ts.Identifier, BindingReferenceAnalysis>;

type BindingReferenceResolver = (name: Identifier) => readonly (TypeScriptMorphNodeType | undefined)[];

export type BindingReference = {
    readonly isWriteAccess: boolean;
    readonly source: SourceFile;
    readonly span: ts.TextSpan;
};

export function referenceTarget(reference: Pick<BindingReference, 'source' | 'span'>): TypeScriptMorphNodeType {
    const { source, span: { start, length } } = reference;
    return source.getDescendantAtStartWithWidth(start, length) ?? source.getDescendantAtPos(start) ?? source;
}

export function localBindingReferences(name: Identifier, declaration: VariableDeclaration): readonly Identifier[] {
    return declaration.getSourceFile().getDescendantsOfKind(SyntaxKind.Identifier).filter(function (reference) {
        return reference !== name && reference.getSymbol()?.getDeclarations().includes(declaration) === true;
    });
}

const bindingReferences = new WeakMap<ts.Program, BindingReferences>();

function referencesInProgram(program: ts.Program): BindingReferences {
    const references: BindingReferences = bindingReferences.get(program) ?? new WeakMap();
    bindingReferences.set(program, references);
    return references;
}

function readBindingReferenceSpans(binding: FunctionDeclaration | Identifier): readonly BindingReference[] {
    const source = binding.getSourceFile();
    const project = source.getProject();
    const languageService = project.getLanguageService().compilerObject;
    const references = languageService.getReferencesAtPosition(source.getFilePath(), binding.getStart()) ?? [];
    return references.map(function (reference) {
        return {
            isWriteAccess: reference.isWriteAccess,
            source: project.getSourceFileOrThrow(reference.fileName),
            span: reference.textSpan
        };
    });
}

function cacheBindingReferenceAnalysis(
    binding: FunctionDeclaration | Identifier,
    references: BindingReferences
): BindingReferenceAnalysis {
    const entries = readBindingReferenceSpans(binding);
    let targets: readonly TypeScriptMorphNodeType[] | null = null;
    const analysis: BindingReferenceAnalysis = {
        entries,
        get targets() {
            targets = targets ?? entries.map(referenceTarget);
            return targets;
        }
    };
    references.set(binding.compilerNode, analysis);
    return analysis;
}

function readBindingReferenceAnalysis(binding: FunctionDeclaration | Identifier): BindingReferenceAnalysis {
    const references = referencesInProgram(binding.getProject().getProgram().compilerObject);
    return references.get(binding.compilerNode) ?? cacheBindingReferenceAnalysis(binding, references);
}

export function readBindingReferences(binding: Identifier): readonly BindingReference[] {
    return readBindingReferenceAnalysis(binding).entries;
}

export function bindingReferenceTargets(binding: FunctionDeclaration | Identifier): readonly TypeScriptMorphNodeType[] {
    return readBindingReferenceAnalysis(binding).targets;
}

export function createBindingReferenceResolver(readReferences: BindingReferenceResolver): BindingReferenceResolver {
    const cached = new WeakMap<Identifier, readonly (TypeScriptMorphNodeType | undefined)[]>();
    return function (name) {
        const existing = cached.get(name);
        if (existing !== undefined) {
            return existing;
        }
        const unique = new Set(readReferences(name));
        unique.delete(name);
        const references = Array.from(unique);
        cached.set(name, references);
        return references;
    };
}
