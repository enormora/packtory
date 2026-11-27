import { createSourceEvaluation } from '../dead-code-eliminator/evaluation/constant-evaluation.ts';
import { establishEvaluationEnvironment } from '../dead-code-eliminator/evaluation/evaluation-environment-establishment.ts';
import type { EvaluatedValue } from '../dead-code-eliminator/evaluation/primitive-value.ts';
import { resolveRuntimeModule } from '../dead-code-eliminator/runtime-module-resolution.ts';
import { createProject } from './typescript-project.ts';

export function functionBodyValue(prelude: string, body: string): EvaluatedValue | undefined {
    const content = `${prelude}\nfunction run() { ${body} }\nconst value = run();\nexport {};`;
    const source = createProject().createSourceFile('input.js', content);
    establishEvaluationEnvironment([ source ], [], resolveRuntimeModule);
    const expression = source.getVariableDeclarationOrThrow('value').getInitializerOrThrow();
    return createSourceEvaluation(source).primitiveValue(expression);
}
