import {
    Node as TypeScriptMorphNode,
    SyntaxKind,
    ts,
    type FunctionDeclaration,
    type SourceFile,
    type Statement
} from 'ts-morph';
import { takeWhile } from 'remeda';
import { bindingValueIsStable } from '../binding-stability.ts';

function directiveText(statement: Statement): string | undefined {
    if (!TypeScriptMorphNode.isExpressionStatement(statement)) {
        return undefined;
    }
    const expression = statement.getExpression();
    return TypeScriptMorphNode.isStringLiteral(expression) ? expression.getText() : undefined;
}

export function sourceIsStrict(source: SourceFile): boolean {
    if (ts.isExternalModule(source.compilerNode)) {
        return true;
    }
    const directives = takeWhile(source.getStatements(), function (statement) {
        return directiveText(statement) !== undefined;
    });
    return directives.some(function (statement) {
        const text = directiveText(statement);
        return text === '"use strict"' || text === "'use strict'";
    });
}

function declarationHasConditionalReplacement(declaration: FunctionDeclaration): boolean {
    const source = declaration.getSourceFile();
    if (sourceIsStrict(source)) {
        return false;
    }
    return source.getDescendantsOfKind(SyntaxKind.FunctionDeclaration).some(function (candidate) {
        return candidate !== declaration && candidate.getName() === declaration.getName() &&
            !TypeScriptMorphNode.isSourceFile(candidate.getParent());
    });
}

export function declarationBindingIsStable(declaration: FunctionDeclaration): boolean {
    const name = declaration.getNameNodeOrThrow();
    if (declarationHasConditionalReplacement(declaration)) {
        return false;
    }
    return bindingValueIsStable(name);
}
