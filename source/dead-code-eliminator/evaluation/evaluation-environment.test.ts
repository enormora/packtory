import assert from 'node:assert';
import { suite, test } from 'mocha';
import { createProject } from '../../test-libraries/typescript-project.ts';
import { createRuntimeModuleResolver } from '../runtime-module-resolution.ts';
import { createSourceEvaluation } from './constant-evaluation.ts';
import { establishEvaluationEnvironment } from './evaluation-environment-establishment.ts';
import { evaluated } from './primitive-value.ts';

suite('evaluation environment', function () {
    test('applies to packages loaded from the installed file system', async function () {
        const project = createProject({
            withFiles: [ {
                filePath: '/project/source/index.js',
                content: 'import { wrap } from "color-lib";\nconst value = wrap("a");\nexport {};'
            } ]
        });
        const fileSystem = project.getFileSystem();
        await fileSystem.writeFile(
            '/project/node_modules/color-lib/package.json',
            '{"type":"module","exports":"./index.js"}'
        );
        await fileSystem.writeFile(
            '/project/node_modules/color-lib/index.js',
            'const prefix = "[";\nexport const wrap = (input) => prefix + input + "]";'
        );
        const source = project.getSourceFileOrThrow('/project/source/index.js');
        establishEvaluationEnvironment([ source ], createRuntimeModuleResolver([]));

        assert.deepStrictEqual(
            createSourceEvaluation(source).knownValue(
                source.getVariableDeclarationOrThrow('value').getInitializerOrThrow()
            ),
            evaluated('[a]')
        );
    });
});
