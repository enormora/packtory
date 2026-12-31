import { isDefined } from 'remeda';
import type { NewExpression } from 'ts-morph';
import { opaqueResult, primitiveResult, type AbstractValue } from './abstract-value.ts';
import type { EvaluationContext } from './evaluation-context.ts';

type RegularExpressionSource = { readonly pattern: string; readonly flags: string | undefined; };

const maximumRegularExpressionArguments = 2;

function textOf(value: AbstractValue | undefined): string | undefined {
    const primitive = primitiveResult(value);
    return primitive?.value === undefined ? undefined : String(primitive.value);
}

function regularExpressionSource(site: NewExpression, context: EvaluationContext): RegularExpressionSource | undefined {
    const texts = site.getArguments().map(function (argument) {
        return textOf(context.evaluate(argument, context));
    });
    const [ pattern, flags ] = texts;
    const complete = texts.length <= maximumRegularExpressionArguments && texts.every(isDefined);
    return complete && pattern !== undefined ? { pattern, flags } : undefined;
}

function sourceIsValid(source: RegularExpressionSource): boolean {
    const { pattern, flags } = source;
    let valid = true;
    try {
        Reflect.construct(RegExp, [ pattern, flags ]);
    } catch {
        valid = false;
    }
    return valid;
}

export function regularExpressionValue(site: NewExpression, context: EvaluationContext): AbstractValue | undefined {
    const source = regularExpressionSource(site, context);
    return source !== undefined && sourceIsValid(source) ? opaqueResult('object') : undefined;
}
