import { Node as TypeScriptMorphNode, type Statement } from 'ts-morph';

export function collectImpureStatements(effects: ReadonlySet<Statement>): readonly Statement[] {
    return Array.from(effects).filter(function (statement) {
        return !TypeScriptMorphNode.isImportDeclaration(statement);
    });
}
