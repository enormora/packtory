import {
    Node as TypeScriptMorphNode,
    type Node as TypeScriptMorphNodeType,
    SyntaxKind,
    type Identifier,
    type VariableDeclaration,
    type FunctionDeclaration,
    type NamespaceImport,
    type Symbol as TypeScriptMorphSymbol,
    type ReferenceEntry,
    type ts
} from 'ts-morph';

type ReferenceLocation = Pick<ReferenceEntry, 'getNode' | 'getSourceFile' | 'getTextSpan'>;

export function referenceTarget(reference: ReferenceLocation): TypeScriptMorphNodeType {
    const span = reference.getTextSpan();
    const node = reference.getNode();
    if (!node.wasForgotten() && node.getStart() === span.getStart() && node.getWidth() === span.getLength()) {
        return node;
    }
    const source = reference.getSourceFile();
    return source.getDescendantAtStartWithWidth(span.getStart(), span.getLength()) ??
        source.getDescendantAtPos(span.getStart()) ?? source;
}

export function localBindingReferences(name: Identifier, declaration: VariableDeclaration): readonly Identifier[] {
    return declaration.getSourceFile().getDescendantsOfKind(SyntaxKind.Identifier).filter(function (reference) {
        return reference !== name && reference.getSymbol()?.getDeclarations().includes(declaration) === true;
    });
}

type BindingReferenceAnalysis = {
    readonly entries: readonly ReferenceEntry[];
    readonly targets: readonly TypeScriptMorphNodeType[];
};
type BindingReferences = WeakMap<ts.FunctionDeclaration | ts.Identifier, BindingReferenceAnalysis>;
const bindingReferences = new WeakMap<ts.Program, BindingReferences>();

function referencesInProgram(program: ts.Program): BindingReferences {
    const existing = bindingReferences.get(program);
    if (existing !== undefined) {
        return existing;
    }
    const references: BindingReferences = new WeakMap();
    bindingReferences.set(program, references);
    return references;
}

function readBindingReferenceAnalysis(binding: FunctionDeclaration | Identifier): BindingReferenceAnalysis {
    const references = referencesInProgram(binding.getProject().getProgram().compilerObject);
    const existing = references.get(binding.compilerNode);
    if (existing !== undefined) {
        return existing;
    }
    const entries = binding.findReferences().flatMap(function (group) {
        return group.getReferences();
    });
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

export function readBindingReferences(binding: Identifier): readonly ReferenceEntry[] {
    return readBindingReferenceAnalysis(binding).entries;
}

export function bindingReferenceTargets(binding: FunctionDeclaration | Identifier): readonly TypeScriptMorphNodeType[] {
    return readBindingReferenceAnalysis(binding).targets;
}

type BindingReferenceResolver = (name: Identifier) => readonly (TypeScriptMorphNodeType | undefined)[];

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

function valueSymbolAt(reference: Identifier): TypeScriptMorphSymbol | undefined {
    const parent = reference.getParent();
    if (TypeScriptMorphNode.isShorthandPropertyAssignment(parent)) {
        return parent.getValueSymbol();
    }
    return TypeScriptMorphNode.isExportSpecifier(parent) ? parent.getLocalTargetSymbol() : reference.getSymbol();
}

export function referenceMayUseBinding(
    reference: TypeScriptMorphNodeType,
    declaration: TypeScriptMorphNodeType
): boolean {
    if (!TypeScriptMorphNode.isIdentifier(reference)) {
        return true;
    }
    const symbol = valueSymbolAt(reference);
    if (symbol === undefined) {
        return true;
    }
    return symbol.getDeclarations().includes(declaration) ||
        symbol.getAliasedSymbol()?.getDeclarations().includes(declaration) === true;
}

function isBindingDeclaration(
    node: TypeScriptMorphNodeType | undefined
): node is FunctionDeclaration | NamespaceImport | VariableDeclaration {
    return TypeScriptMorphNode.isVariableDeclaration(node) || TypeScriptMorphNode.isFunctionDeclaration(node) ||
        TypeScriptMorphNode.isNamespaceImport(node);
}

export function referenceIsModuleBinding(reference: TypeScriptMorphNodeType): boolean {
    const parent = reference.getParent();
    return TypeScriptMorphNode.isImportSpecifier(parent) || TypeScriptMorphNode.isExportSpecifier(parent) ||
        TypeScriptMorphNode.isImportClause(parent);
}

export function referenceDeclaresBinding(reference: TypeScriptMorphNodeType): boolean {
    const parent = reference.getParent();
    return isBindingDeclaration(parent) && parent.getNameNode()?.getStart() === reference.getStart();
}

export function referenceAliasName(reference: TypeScriptMorphNodeType): Identifier | undefined {
    const parent = reference.getParent();
    if (
        !TypeScriptMorphNode.isVariableDeclaration(parent) ||
        parent.getInitializer()?.getStart() !== reference.getStart()
    ) {
        return undefined;
    }
    return parent.getNameNode().asKind(SyntaxKind.Identifier);
}
