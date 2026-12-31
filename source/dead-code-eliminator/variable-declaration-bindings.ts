import { Node as TypeScriptMorphNode, type BindingElement, type VariableDeclaration } from 'ts-morph';
import { identifierOf, type BindingName } from './binding-name.ts';

export type VariableDeclarationBinding = {
    readonly name: string;
    readonly declarationNode: BindingElement | VariableDeclaration;
    readonly referenceNode: VariableDeclaration;
};

export function collectVariableDeclarationBindings(
    declarator: VariableDeclaration
): readonly VariableDeclarationBinding[] {
    type BindingCollector = (
        nameNode: BindingName,
        declarationNode: BindingElement | VariableDeclaration
    ) => readonly VariableDeclarationBinding[];
    const collectBindingsFromNameNode: BindingCollector = function (nameNode, declarationNode) {
        if (TypeScriptMorphNode.isIdentifier(nameNode)) {
            return [ { name: nameNode.getText(), declarationNode, referenceNode: declarator } ];
        }
        return nameNode.getElements().flatMap(function (element) {
            if (!TypeScriptMorphNode.isBindingElement(element)) {
                return [];
            }
            return collectBindingsFromNameNode(element.getNameNode(), element);
        });
    };

    return collectBindingsFromNameNode(declarator.getNameNode(), declarator);
}

export function variableDeclarationSurvives(
    declarator: VariableDeclaration,
    survivingNames: ReadonlySet<string>
): boolean {
    if (identifierOf(declarator.getNameNode()) === undefined) {
        return true;
    }
    return survivingNames.has(declarator.getName());
}
