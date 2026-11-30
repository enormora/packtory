import assert from 'node:assert';
import path from 'node:path';
import { suite, test } from 'mocha';
import type { LocalFile } from '../dependency-scanner/dependency-graph.ts';
import type { TransferableFileDescription } from '../file-manager/file-description.ts';
import { requestBundleRoots } from './bundle-resource-lookup.ts';

function localFile(filePath: string): LocalFile {
    return { filePath, targetFilePath: path.basename(filePath), directDependencies: new Set(), moduleReferences: [] };
}

async function loadRoot(file: LocalFile): Promise<TransferableFileDescription> {
    return {
        inputFilePath: file.filePath,
        targetFilePath: file.targetFilePath,
        content: '',
        isExecutable: false
    };
}

const requests = { javaScript: localFile, declaration: localFile, json: localFile };

suite('bundle-resource-lookup', function () {
    test('loads JSON and declaration-only roots from their scanned files', async function () {
        const load = requestBundleRoots(
            { types: { declarationFile: '/source/index.d.ts' }, config: { json: '/source/config.json' } },
            requests
        );
        const result = await load(loadRoot);

        assert.strictEqual(result.types?.declarationFile?.inputFilePath, '/source/index.d.ts');
        assert.strictEqual(result.config?.json?.inputFilePath, '/source/config.json');
    });

    test('loads an explicitly declared companion and keeps an undeclared companion absent', async function () {
        const load = requestBundleRoots({
            script: { javaScript: '/source/index.js', declarationFile: '/source/index.d.ts' },
            onlyScript: { javaScript: '/source/index.js' }
        }, requests);
        const result = await load(loadRoot);

        assert.strictEqual(result.script?.javaScript?.targetFilePath, 'index.js');
        assert.strictEqual(result.script.declarationFile?.targetFilePath, 'index.d.ts');
        assert.strictEqual(result.onlyScript?.declarationFile, undefined);
    });
});
