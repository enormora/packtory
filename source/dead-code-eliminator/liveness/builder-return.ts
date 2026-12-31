import {
    Node as TypeScriptMorphNode,
    SyntaxKind,
    type ArrowFunction,
    type Block,
    type Statement,
    type Expression,
    type FunctionDeclaration,
    type FunctionExpression,
    type MethodDeclaration
} from 'ts-morph';
import { identifierOf } from '../binding-name.ts';
import { returnCreationIsPure } from './returned-structure-purity.ts';

export type BuilderFunction = ArrowFunction | FunctionDeclaration | FunctionExpression | MethodDeclaration;

function firstBodyStatement(body: Block): Statement | undefined {
    return body.getStatements().find(function (statement) {
        return !TypeScriptMorphNode.isEmptyStatement(statement) &&
            !(TypeScriptMorphNode.isExpressionStatement(statement) &&
                TypeScriptMorphNode.isStringLiteral(statement.getExpression()));
    });
}

export function builderReturnExpression(builder: BuilderFunction): Expression | undefined {
    const body = builder.getBody();
    if (TypeScriptMorphNode.isExpression(body)) {
        return body;
    }
    const block = body?.asKind(SyntaxKind.Block);
    const first = block === undefined ? undefined : firstBodyStatement(block);
    return TypeScriptMorphNode.isReturnStatement(first) ? first.getExpression() : undefined;
}

function builderParametersArePure(builder: BuilderFunction): boolean {
    return builder.getParameters().every(function (parameter) {
        return identifierOf(parameter.getNameNode()) !== undefined && parameter.getInitializer() === undefined;
    });
}

export function builderIsSynchronous(builder: BuilderFunction): boolean {
    return !builder.isAsync() && (TypeScriptMorphNode.isArrowFunction(builder) || !builder.isGenerator());
}

function builderVoidReturnIsPure(builder: BuilderFunction): boolean {
    const body = builder.getBody()?.asKind(SyntaxKind.Block);
    if (body === undefined) {
        return false;
    }
    const first = firstBodyStatement(body);
    return first === undefined || TypeScriptMorphNode.isReturnStatement(first);
}

export function builderBodyIsPure(builder: BuilderFunction): boolean {
    if (!builderIsSynchronous(builder) || !builderParametersArePure(builder)) {
        return false;
    }
    const returned = builderReturnExpression(builder);
    return returned === undefined
        ? builderVoidReturnIsPure(builder)
        : returnCreationIsPure(returned, new Set(builder.getParameters()));
}

function builderHeaderText(builder: BuilderFunction): string {
    const headerEnd = builder.getBody()?.getStart() ?? builder.getEnd();
    return builder.getSourceFile().getFullText().slice(builder.getPos(), headerEnd);
}

export function builderCallIsPure(builder: BuilderFunction): boolean {
    return builderHeaderText(builder).includes('@__NO_SIDE_EFFECTS__') || builderBodyIsPure(builder);
}
