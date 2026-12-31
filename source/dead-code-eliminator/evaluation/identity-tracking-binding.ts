import { Node as TypeScriptMorphNode, SyntaxKind, type Identifier, type VariableDeclaration } from 'ts-morph';
import { objectOfResult, type Allocation } from './abstract-value.ts';
import { declarationOf } from './resolved-declaration.ts';
import type { CellChange } from './state-journal.ts';
import { declarationOfCell } from './local-scope.ts';

function isComparedOrAssigned(identifier: Identifier): boolean {
    const parent = identifier.getParentOrThrow();
    if (!TypeScriptMorphNode.isBinaryExpression(parent)) {
        return false;
    }
    const operator = parent.getOperatorToken().getKind();
    const isAssigned = operator === SyntaxKind.EqualsToken && parent.getLeft() === identifier;
    const isCompared = operator === SyntaxKind.EqualsEqualsEqualsToken ||
        operator === SyntaxKind.ExclamationEqualsEqualsToken;
    return isAssigned || isCompared;
}

function bindingIsOnlyComparedByIdentity(declaration: VariableDeclaration): boolean {
    const name = declaration.getNameNode();
    return declaration.getSourceFile().getDescendantsOfKind(SyntaxKind.Identifier).every(function (identifier) {
        return identifier === name || declarationOf(identifier) !== declaration || isComparedOrAssigned(identifier);
    });
}

export function cellChangeIsUnobservable(change: CellChange, allocation: Allocation): boolean {
    const declaration = declarationOfCell(change.cell);
    const isFreshObject = objectOfResult(change.value)?.allocation === allocation;
    return isFreshObject && TypeScriptMorphNode.isVariableDeclaration(declaration) &&
        bindingIsOnlyComparedByIdentity(declaration);
}
