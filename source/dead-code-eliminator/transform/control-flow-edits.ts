import {
    Node as TypeScriptMorphNode,
    type ExpressionStatement,
    type Node as TypeScriptMorphNodeType,
    type SourceFile
} from 'ts-morph';
import { createSourceEvaluation, type SourceEvaluation } from '../evaluation/constant-evaluation.ts';
import { conditionOutcome } from '../evaluation/condition-outcome.ts';
import { rewriteRetainedSource, type SourcePart } from './source-replacement.ts';
import { constantSwitchSource } from './switch-reduction.ts';
import { emptyStatement, constantBranchSource } from './constant-branch-source.ts';
import { conditionalSource, shortCircuitSource } from './selected-operand-source.ts';

function emptyDoSource(node: TypeScriptMorphNodeType, evaluate: SourceEvaluation): readonly SourcePart[] | undefined {
    if (!TypeScriptMorphNode.isDoStatement(node) || !emptyStatement(node.getStatement())) {
        return undefined;
    }
    const expression = node.getExpression();
    return evaluate.canDiscard(expression) && conditionOutcome(expression, evaluate, 0).truthy === false
        ? [ ';' ]
        : undefined;
}

function pureStatementSource(
    statement: ExpressionStatement,
    evaluate: SourceEvaluation
): readonly SourcePart[] | undefined {
    const expression = statement.getExpression();
    if (TypeScriptMorphNode.isStringLiteral(expression)) {
        return undefined;
    }
    return evaluate.knownValue(expression) === undefined ? undefined : [ ';' ];
}

function replacementSource(
    node: TypeScriptMorphNodeType,
    evaluate: SourceEvaluation
): readonly SourcePart[] | undefined {
    if (TypeScriptMorphNode.isIfStatement(node)) {
        return constantBranchSource(node, evaluate);
    }
    if (TypeScriptMorphNode.isConditionalExpression(node)) {
        return conditionalSource(node, evaluate);
    }
    if (TypeScriptMorphNode.isBinaryExpression(node)) {
        return shortCircuitSource(node, evaluate);
    }
    if (TypeScriptMorphNode.isExpressionStatement(node)) {
        return pureStatementSource(node, evaluate);
    }
    return TypeScriptMorphNode.isSwitchStatement(node)
        ? constantSwitchSource(node, evaluate)
        : emptyDoSource(node, evaluate);
}

export function controlFlowEdits(sourceFile: SourceFile): ReturnType<typeof rewriteRetainedSource> {
    const evaluate = createSourceEvaluation(sourceFile);
    function rewrite(node: TypeScriptMorphNodeType): ReturnType<typeof rewriteRetainedSource> {
        const content = replacementSource(node, evaluate);
        return content === undefined
            ? node.forEachChildAsArray().flatMap(rewrite)
            : rewriteRetainedSource(node, content, rewrite);
    }
    return rewrite(sourceFile);
}
