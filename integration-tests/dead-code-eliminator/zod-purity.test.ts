import assert from 'node:assert';
import path from 'node:path';
import { suite, test } from 'mocha';
import { ModuleKind, ModuleResolutionKind, Project, ScriptTarget, type SourceFile } from 'ts-morph';
import { createExpressionPurityChecker } from '../../source/dead-code-eliminator/expression-purity.ts';
import { establishEvaluationEnvironment } from '../../source/dead-code-eliminator/evaluation/evaluation-environment-establishment.ts';
import { createSideEffectClassifier } from '../../source/dead-code-eliminator/side-effect-classifier.ts';
import { resolveRuntimeModule } from '../../source/dead-code-eliminator/runtime-module-resolution.ts';
import type { DeadCodeEliminationSettings } from '../../source/configuration/dead-code-elimination-settings.ts';

function sourceFileWithInstalledPackages(
    content: string,
    settings: DeadCodeEliminationSettings | undefined
): SourceFile {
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
        path.join(process.cwd(), 'target/dead-code-elimination-zod-entry.ts'),
        content
    );
    establishEvaluationEnvironment([ sourceFile ], settings?.pureImports ?? [], resolveRuntimeModule);
    return sourceFile;
}

suite('Zod purity integration', function () {
    test('proves typed namespace aliases through runtime ESM declarations', function () {
        const sourceFile = sourceFileWithInstalledPackages(
            'import * as mini from "zod/mini"; const z = mini.z; const make = z.object; const schema = make({ value: z.string() });',
            undefined
        );
        const expression = sourceFile.getVariableDeclarationOrThrow('schema').getInitializerOrThrow();
        assert.strictEqual(createExpressionPurityChecker()(expression), true);
    });

    test('proves Zod mini schema construction pure through runtime ESM resolution', function () {
        const sourceFile = sourceFileWithInstalledPackages(
            'import { z } from "zod/mini";\nconst schema = z.object({ value: z.string() });',
            undefined
        );
        const expression = sourceFile.getVariableDeclarationOrThrow('schema').getInitializerOrThrow();

        const isPure = createExpressionPurityChecker();
        assert.strictEqual(isPure(expression), true);
    });

    test('proves Zod mini enum construction pure through its aliased export', function () {
        const sourceFile = sourceFileWithInstalledPackages(
            'import { z } from "zod/mini";\nconst schema = z.enum([ "first", "second" ]);',
            undefined
        );
        const expression = sourceFile.getVariableDeclarationOrThrow('schema').getInitializerOrThrow();

        assert.strictEqual(createExpressionPurityChecker()(expression), true);
    });

    for (
        const statement of [
            'const schema = z.string().check(z.minLength(1));',
            'const schema = z.number().check(z.int(), z.nonnegative());',
            'const schema = z.strictObject({ value: z.string() }).check(z.refine(function (value) { return true; }));',
            'const schema = z.readonly(z.record(z.string(), z.string())).check(z.refine(function (value) { return true; }));'
        ]
    ) {
        test(`classifies Zod mini fluent builder calls as pure without trust settings: ${statement}`, function () {
            const sourceFile = sourceFileWithInstalledPackages(`import { z } from "zod/mini";\n${statement}`, {
                enabled: true
            });
            assert.deepStrictEqual(createSideEffectClassifier()(sourceFile), []);
        });
    }

    for (
        const statement of [
            'z.config({ localeError: undefined });',
            'const schema = z.string().register(z.globalRegistry, { id: "value" });',
            'z.globalRegistry.add(z.string(), { id: "value" });'
        ]
    ) {
        test(`keeps Zod configuration as a side effect: ${statement}`, function () {
            const sourceFile = sourceFileWithInstalledPackages(`import { z } from "zod/mini";\n${statement}`, {
                enabled: true
            });
            assert.notDeepStrictEqual(createSideEffectClassifier()(sourceFile), []);
        });
    }
});
