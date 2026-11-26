import assert from 'node:assert';
import path from 'node:path';
import { suite, test } from 'mocha';
import { ModuleKind, ModuleResolutionKind, Project, ScriptTarget, type SourceFile } from 'ts-morph';
import { establishEvaluationEnvironment } from '../../source/dead-code-eliminator/evaluation/evaluation-environment-establishment.ts';
import { createSideEffectClassifier } from '../../source/dead-code-eliminator/side-effect-classifier.ts';
import { resolveRuntimeModule } from '../../source/dead-code-eliminator/runtime-module-resolution.ts';

function sourceFileWithInstalledPackages(content: string): SourceFile {
    const project = new Project({
        compilerOptions: {
            allowJs: true,
            esModuleInterop: true,
            module: ModuleKind.Node16,
            moduleResolution: ModuleResolutionKind.Node16,
            target: ScriptTarget.ES2022,
            noLib: true,
            types: []
        },
        skipLoadingLibFiles: true
    });
    const sourceFile = project.createSourceFile(
        path.join(process.cwd(), 'target/dead-code-elimination-yoctocolors-entry.ts'),
        content
    );
    establishEvaluationEnvironment([ sourceFile ], [], resolveRuntimeModule);
    return sourceFile;
}

suite('Yoctocolors purity integration', function () {
    test('proves nested color calls pure by evaluating the package source', function () {
        const classifySideEffects = createSideEffectClassifier();
        const sourceFile = sourceFileWithInstalledPackages(
            'import { bold, green, red } from "yoctocolors";\nconst success = bold(green("ok"));\nconst failure = bold(red("no"));'
        );

        assert.deepStrictEqual(classifySideEffects(sourceFile), []);
    });

    test('keeps a color call with an object argument impure', function () {
        const classifySideEffects = createSideEffectClassifier();
        const sourceFile = sourceFileWithInstalledPackages(
            'import { bold } from "yoctocolors";\nconst label = bold({ toString() { return "x"; } });'
        );

        const effects = classifySideEffects(sourceFile).map(function ({ statement, kind }) {
            return { text: statement.getText(), kind };
        });

        assert.deepStrictEqual(effects, [
            { text: 'const label = bold({ toString() { return "x"; } });', kind: 'variable initializer' }
        ]);
    });
});
