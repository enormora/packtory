import type { SourceFile } from 'ts-morph';
import { hasDynamicScope } from '../dynamic-scope.ts';
import { runtimeSourceIsValid } from '../runtime-source-validity.ts';

export function sourceIsEvaluable(source: SourceFile): boolean {
    return runtimeSourceIsValid(source) && !hasDynamicScope(source);
}
