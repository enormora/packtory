import assert from 'node:assert';
import { suite, test } from 'mocha';
import { SyntaxKind } from 'ts-morph';
import { createProject } from '../../test-libraries/typescript-project.ts';
import { resolvesToGlobal } from './global-reference.ts';

type DeclarationFile = { readonly filePath: string; readonly content: string; };

function encoderResolvesToGlobal(declarationFile: DeclarationFile): boolean {
    const project = createProject({
        withFiles: [
            declarationFile,
            { filePath: '/project/source/index.ts', content: 'const encoder = new TextEncoder();\nexport {};' }
        ]
    });
    const reference = project
        .getSourceFileOrThrow('/project/source/index.ts')
        .getDescendantsOfKind(SyntaxKind.Identifier)
        .find(function isEncoderName(identifier) {
            return identifier.getText() === 'TextEncoder';
        });
    return reference !== undefined && resolvesToGlobal(reference);
}

suite('global references', function () {
    test('treats a name declared only by environment typings in node_modules as global', function () {
        assert.strictEqual(
            encoderResolvesToGlobal({
                filePath: '/project/node_modules/@types/node/util.d.ts',
                content: 'declare var TextEncoder: { new (): object; };'
            }),
            true
        );
    });

    for (
        const declarationFile of [
            { filePath: '/project/source/globals.d.ts', content: 'declare var TextEncoder: { new (): object; };' },
            {
                filePath: '/project/node_modules/shim/index.ts',
                content: 'declare var TextEncoder: { new (): object; };'
            }
        ]
    ) {
        test(`does not treat a name declared by ${declarationFile.filePath} as global`, function () {
            assert.strictEqual(encoderResolvesToGlobal(declarationFile), false);
        });
    }
});
