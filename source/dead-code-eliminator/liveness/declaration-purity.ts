import {
    Node as TypeScriptMorphNode,
    type FunctionDeclaration,
    type VariableDeclaration
} from 'ts-morph';
import { constant } from 'remeda';
import { bindingValueIsStable } from '../binding-stability.ts';
import { bindingShapeIsStable } from '../binding-shape-stability.ts';
import { identifierOf } from '../binding-name.ts';
import type {
    BuilderFunction
} from './builder-return.ts';
import {
    callablePurity,
    builderReturnObjectEntries,
    objectLiteralExportEntries,
    type ExportPurityEntry
} from './object-export-purity.ts';

function variableExportIsStable(declaration: VariableDeclaration): boolean {
    const identifier = identifierOf(declaration.getNameNode());
    if (identifier === undefined || !bindingValueIsStable(identifier)) {
        return false;
    }
    return !TypeScriptMorphNode.isObjectLiteralExpression(declaration.getInitializer()) ||
        bindingShapeIsStable(identifier, constant(false));
}

function* callableExportEntries(name: string, builder: BuilderFunction): Iterable<ExportPurityEntry> {
    const path = [ name ];
    yield [ path, callablePurity(builder) ];
    yield* builderReturnObjectEntries(path, builder, objectLiteralExportEntries);
}

export function* variableExportEntries(declaration: VariableDeclaration): Iterable<ExportPurityEntry> {
    if (!variableExportIsStable(declaration)) {
        return;
    }
    const initializer = declaration.getInitializer();
    const name = declaration.getName();
    if (TypeScriptMorphNode.isObjectLiteralExpression(initializer)) {
        yield* objectLiteralExportEntries([ name ], initializer);
    }
    if (TypeScriptMorphNode.isFunctionExpression(initializer) || TypeScriptMorphNode.isArrowFunction(initializer)) {
        yield* callableExportEntries(name, initializer);
    }
}

export function* functionDeclarationEntries(declaration: FunctionDeclaration): Iterable<ExportPurityEntry> {
    const name = declaration.getNameNodeOrThrow();
    if (bindingValueIsStable(name)) {
        yield* callableExportEntries(name.getText(), declaration);
    }
}

export function* localDeclarationEntries(declaration: TypeScriptMorphNode): Iterable<ExportPurityEntry> {
    if (TypeScriptMorphNode.isFunctionDeclaration(declaration)) {
        yield* functionDeclarationEntries(declaration);
    }
    if (TypeScriptMorphNode.isVariableDeclaration(declaration)) {
        yield* variableExportEntries(declaration);
    }
}
