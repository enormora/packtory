import type { SourceFile } from 'ts-morph';
import { establishEvaluationEnvironment } from '../dead-code-eliminator/evaluation/evaluation-environment-establishment.ts';
import { resolveProjectModule } from './project-module-resolver.ts';
import { createProject } from './typescript-project.ts';

export function withSource(content: string): SourceFile {
    const project = createProject({ withFiles: [ { filePath: '/source.ts', content } ] });
    establishEvaluationEnvironment(project.getSourceFiles(), resolveProjectModule);
    return project.getSourceFileOrThrow('/source.ts');
}
