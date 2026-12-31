import type { SourcePreparation } from '../../source-transformation/source-preparation.ts';
import { hasDynamicScope } from '../dynamic-scope.ts';
import { runtimeSourceIsValid } from '../runtime-source-validity.ts';
import { removeUnreachableStatements } from './unreachable-statements.ts';
import { controlFlowEdits } from './control-flow-edits.ts';

export function simplifyConstantControlFlow(preparation: SourcePreparation): void {
    const { sourceFile } = preparation;
    if (hasDynamicScope(sourceFile) || !runtimeSourceIsValid(sourceFile)) {
        return;
    }
    const edits = controlFlowEdits(sourceFile);
    if (edits.length > 0) {
        preparation.applyEdits(edits);
    }
    removeUnreachableStatements(preparation);
}
