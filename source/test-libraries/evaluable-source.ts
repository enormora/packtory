import type { SourceFile } from 'ts-morph';
import { establishEvaluationEnvironment } from '../dead-code-eliminator/evaluation/evaluation-environment-establishment.ts';
import { resolveRuntimeModule } from '../dead-code-eliminator/runtime-module-resolution.ts';
import { createProject } from './typescript-project.ts';

export function createEvaluableSource(content: string): SourceFile {
    const source = createProject().createSourceFile('input.js', content);
    establishEvaluationEnvironment([ source ], resolveRuntimeModule);
    return source;
}
