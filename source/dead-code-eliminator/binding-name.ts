import {
    Node as TypeScriptMorphNode,
    type BindingElement,
    type Identifier,
    type ObjectBindingPattern
} from 'ts-morph';

export type BindingName = ReturnType<BindingElement['getNameNode']>;

export function identifierOf(name: BindingName): Identifier | undefined {
    return TypeScriptMorphNode.isIdentifier(name) ? name : undefined;
}

export function objectPatternOf(name: BindingName | undefined): ObjectBindingPattern | undefined {
    return TypeScriptMorphNode.isObjectBindingPattern(name) ? name : undefined;
}
