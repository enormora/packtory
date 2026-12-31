import type { SourceFile } from 'ts-morph';
import { establishEvaluationEnvironment } from '../dead-code-eliminator/evaluation/evaluation-environment-establishment.ts';
import { resolveProjectModule } from './project-module-resolver.ts';
import { createProject } from './typescript-project.ts';

export function createEvaluableSource(content: string): SourceFile {
    const source = createProject().createSourceFile('input.js', content);
    establishEvaluationEnvironment([ source ], resolveProjectModule);
    return source;
}
