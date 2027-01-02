import assert from 'node:assert';
import { execFile as executeFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir as temporaryDirectory } from 'node:os';
import path from 'node:path';
import { fileURLToPath as fileAddressToPath } from 'node:url';
import { suite, test } from 'mocha';

const inspectionTimeoutMilliseconds = 60_000;
const entryPointPath = fileAddressToPath(
    new URL('../../source/packages/command-line-interface/command-line-interface.entry-point.ts', import.meta.url)
);

async function inspectProjectConfiguration(projectFolder: string): Promise<string> {
    return await new Promise(function (resolve, reject) {
        executeFile(
            process.execPath,
            [ '--experimental-strip-types', entryPointPath, 'configuration', 'inspect' ],
            { cwd: projectFolder, encoding: 'utf8', timeout: inspectionTimeoutMilliseconds },
            function (error, standardOutput) {
                if (error === null) {
                    resolve(standardOutput);
                    return;
                }
                reject(new Error(standardOutput, { cause: error }));
            }
        );
    });
}

suite('configuration-loading', function () {
    test('CLI loads the configuration from a project folder with URL syntax in its name', async function () {
        const projectFolder = await mkdtemp(path.join(temporaryDirectory(), 'packtory-project-#%20-'));
        try {
            const configuration = {
                registrySettings: { registryAddress: 'https://registry.example' },
                commonPackageSettings: {
                    sourcesFolder: 'dist',
                    mainPackageManifest: { type: 'module' },
                    publishSettings: { access: 'public' }
                },
                packages: [ { name: 'package-from-project-folder', roots: { main: { javaScript: 'index.js' } } } ]
            };
            await writeFile(
                path.join(projectFolder, 'packtory.config.js'),
                `export const configuration = ${JSON.stringify(configuration)};`
            );

            const standardOutput = await inspectProjectConfiguration(projectFolder);

            assert.match(standardOutput, /^- package-from-project-folder$/mu);
        } finally {
            await rm(projectFolder, { recursive: true });
        }
    });
});
