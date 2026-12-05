import { Node as TypeScriptMorphNode, type Identifier, type Node as TypeScriptMorphNodeType } from 'ts-morph';
import { hasDynamicScope } from '../dynamic-scope.ts';

export function referencedSymbol(reference: TypeScriptMorphNodeType): ReturnType<TypeScriptMorphNodeType['getSymbol']> {
    const parent = reference.getParent();
    return TypeScriptMorphNode.isShorthandPropertyAssignment(parent) ? parent.getValueSymbol() : reference.getSymbol();
}

export function bindingDeclarationsOf(reference: TypeScriptMorphNodeType): readonly TypeScriptMorphNodeType[] {
    const declarations = referencedSymbol(reference)?.getDeclarations() ?? [];
    return declarations.filter(function isBindingDeclaration(declaration) {
        return !TypeScriptMorphNode.isExpression(declaration);
    });
}

export function declarationOf(reference: TypeScriptMorphNodeType): TypeScriptMorphNodeType | undefined {
    const declarations = bindingDeclarationsOf(reference);
    return declarations.length === 1 ? declarations[0] : undefined;
}

export function resolvesToGlobal(reference: Identifier, declarations: readonly TypeScriptMorphNodeType[]): boolean {
    return declarations.length === 0 && !hasDynamicScope(reference.getSourceFile());
}

export function intrinsicUndefined(reference: Identifier): boolean {
    return reference.getText() === 'undefined' && resolvesToGlobal(reference, bindingDeclarationsOf(reference));
}
