import { classifySideEffects } from '../dead-code-eliminator/side-effect-classifier.ts';
import { establishEvaluationEnvironment } from '../dead-code-eliminator/evaluation/evaluation-environment-establishment.ts';
import { resolveProjectModule } from './project-module-resolver.ts';
import { createProject } from './typescript-project.ts';

export function classify(content: string): readonly { readonly line: number; readonly kind: string; }[] {
    const project = createProject({ withFiles: [ { filePath: 'index.ts', content } ] });
    establishEvaluationEnvironment(project.getSourceFiles(), resolveProjectModule);
    const result = classifySideEffects(project.getSourceFileOrThrow('index.ts'));
    return result.map(function (effect) {
        return { line: effect.statement.getStartLineNumber(), kind: effect.kind };
    });
}
