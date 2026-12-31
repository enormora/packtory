import { Node as TypeScriptMorphNode, type Expression, type VariableDeclaration } from 'ts-morph';
import type { UnusedValueResolver } from '../evaluation/unused-operand-effects.ts';
import { unwrapExpression } from '../expression-unwrapping.ts';
import type { ExpressionPurityChecker } from '../imported-expression-origin.ts';
import { bindingHasOnlyUses } from '../binding-uses.ts';
import type { SourcePart } from './source-replacement.ts';

export function discardedValueSource(
    expression: Expression,
    resolveUnused: UnusedValueResolver
): readonly SourcePart[] | undefined {
    const retained = resolveUnused(expression);
    if (retained === undefined) {
        return undefined;
    }
    return retained.length === 0 ? [ ';' ] : retained.flatMap(function (argument): readonly SourcePart[] {
        return TypeScriptMorphNode.isExpression(argument)
            ? [ '(', argument, ');' ]
            : [ '({', argument, '});' ];
    });
}

function residualInitializer(
    initializer: Expression,
    resolveUnused: UnusedValueResolver,
    isPure: ExpressionPurityChecker
): readonly SourcePart[] | undefined {
    const residual = discardedValueSource(initializer, resolveUnused);
    if (residual !== undefined) {
        return residual;
    }
    if (TypeScriptMorphNode.isClassExpression(unwrapExpression(initializer)) || isPure(initializer)) {
        return undefined;
    }
    return [ '(', initializer, ');' ];
}

export function residualDeclaration(
    declaration: VariableDeclaration,
    resolveUnused: UnusedValueResolver,
    isPure: ExpressionPurityChecker
): readonly SourcePart[] | undefined {
    if (!bindingHasOnlyUses(declaration.getNameNode(), declaration, new Set())) {
        return undefined;
    }
    const initializer = declaration.getInitializer();
    return initializer === undefined ? [ ';' ] : residualInitializer(initializer, resolveUnused, isPure);
}
