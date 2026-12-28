import assert from 'node:assert';
import path from 'node:path';
import fileSystem from 'node:fs';
import { tmpdir as temporaryDirectory } from 'node:os';
import { execFile as executeFile } from 'node:child_process';
import { suite, test } from 'mocha';
import { z } from 'zod/mini';
import { omit } from 'remeda';
import { createFileManager } from '../../source/file-manager/node-file-manager.ts';
import {
    packPackage,
    resolveAndLinkAll,
    type PacktoryConfiguration
} from '../../source/packages/packtory/packtory.entry-point.ts';

const fileManager = createFileManager({ hostFileSystem: fileSystem.promises });
const readArtifactText = fileManager.readFile;

async function readManifest(packageFolder: string): Promise<Record<string, unknown>> {
    const content = await readArtifactText(path.join(packageFolder, 'package.json'));
    return z.record(z.string(), z.unknown()).parse(JSON.parse(content));
}

async function sharedPrivateConfiguration(
    projectFolder: string,
    allowList: readonly string[]
): Promise<PacktoryConfiguration> {
    const sourcesFolder = path.join(projectFolder, 'source');
    await fileManager.writeFile(
        path.join(sourcesFolder, 'a.js'),
        'export { answer } from "./shared.js";\nexport { marker } from "./b.js";\n'
    );
    await fileManager.writeFile(
        path.join(sourcesFolder, 'b.js'),
        'export { answer } from "./shared.js";\nexport const marker = "bundled";\n'
    );
    await fileManager.writeFile(path.join(sourcesFolder, 'shared.js'), 'export function answer() { return 42; }\n');
    await fileManager.writeFile(path.join(sourcesFolder, 'shared.d.ts'), 'export declare function answer(): number;\n');
    await fileManager.writeFile(path.join(sourcesFolder, 'a.d.ts'), 'export { answer } from "./shared.js";\n');
    await fileManager.writeFile(path.join(sourcesFolder, 'b.d.ts'), 'export { answer } from "./shared.js";\n');
    return {
        commonPackageSettings: {
            sourcesFolder,
            mainPackageManifest: { type: 'module' },
            publishSettings: { access: 'public' },
            deadCodeElimination: { enabled: false }
        },
        checks: { noDuplicatedFiles: { enabled: true, allowList } },
        packages: [
            {
                name: 'package-a',
                packageInterface: { modules: [ { export: '.', root: 'main' } ] },
                roots: {
                    main: {
                        javaScript: path.join(sourcesFolder, 'a.js'),
                        declarationFile: path.join(sourcesFolder, 'a.d.ts')
                    }
                },
                bundleDependencies: [ 'package-b' ]
            },
            {
                name: 'package-b',
                packageInterface: { modules: [ { export: '.', root: 'main' } ] },
                roots: {
                    main: {
                        javaScript: path.join(sourcesFolder, 'b.js'),
                        declarationFile: path.join(sourcesFolder, 'b.d.ts')
                    }
                }
            }
        ]
    };
}

async function importConsumerArtifact(artifactFolder: string): Promise<string> {
    const consumerFolder = await fileSystem.promises.mkdtemp(path.join(temporaryDirectory(), 'packtory-consumer-'));
    try {
        await fileSystem.promises.cp(artifactFolder, path.join(consumerFolder, 'node_modules/package-a'), {
            recursive: true
        });
        return await new Promise<string>(function (resolve, reject) {
            executeFile(
                process.execPath,
                [
                    '--input-type=module',
                    '-e',
                    'const { answer, marker } = await import("package-a"); console.log(JSON.stringify([answer(), marker]));'
                ],
                { cwd: consumerFolder, env: { NODE_PATH: '' }, timeout: 10_000 },
                function (error, standardOutput) {
                    if (error instanceof Error) {
                        reject(error);
                        return;
                    }
                    resolve(standardOutput.trim());
                }
            );
        });
    } finally {
        await fileSystem.promises.rm(consumerFolder, { recursive: true, force: true });
    }
}

async function verifySharedPrivateArtifact(configuration: PacktoryConfiguration, projectFolder: string): Promise<void> {
    const outputPath = path.join(projectFolder, 'artifact');
    const outcome = await packPackage(
        {
            ...configuration,
            checks: {
                noDuplicatedFiles: {
                    enabled: true,
                    allowList: [
                        path.join(projectFolder, 'source/shared.js'),
                        path.join(projectFolder, 'source/shared.d.ts')
                    ]
                }
            }
        },
        { packageName: 'package-a', format: 'folder', outputPath, version: '1.2.3', vendorDependencies: true }
    );
    assert.deepStrictEqual(outcome.result.isOk ? outcome.result.value : outcome.result.error, undefined);
    assert.strictEqual(
        await readArtifactText(path.join(outputPath, 'a.js')),
        'export { answer } from "./shared.js";\nexport { marker } from "package-b";\n'
    );
    assert.strictEqual(
        await readArtifactText(path.join(outputPath, 'shared.d.ts')),
        'export declare function answer(): number;\n'
    );
    const manifest = await readManifest(path.join(outputPath, 'node_modules/package-b'));
    assert.deepStrictEqual(manifest.exports, { '.': { import: './b.js', types: './b.d.ts' } });
    assert.strictEqual(await importConsumerArtifact(outputPath), '[42,"bundled"]');
}

async function verifyDuplicationConsent(projectFolder: string): Promise<void> {
    const configuration = await sharedPrivateConfiguration(projectFolder, []);
    const rejected = await resolveAndLinkAll(configuration);
    assert.strictEqual(rejected.result.isErr, true);
    assert.partialDeepStrictEqual(rejected.result.error, { type: 'checks' });
    await verifySharedPrivateArtifact(configuration, projectFolder);
}

async function verifyImplicitSharingArtifact(projectFolder: string): Promise<void> {
    const explicitConfiguration = await sharedPrivateConfiguration(projectFolder, []);
    const outputPath = path.join(projectFolder, 'artifact');
    const outcome = await packPackage(
        {
            ...explicitConfiguration,
            packages: explicitConfiguration.packages.map(function useImplicitSurface(packageConfiguration) {
                return omit(packageConfiguration, [ 'packageInterface' ]);
            })
        },
        { packageName: 'package-a', format: 'folder', outputPath, version: '1.2.3', vendorDependencies: true }
    );
    assert.deepStrictEqual(outcome.result.isOk ? outcome.result.value : outcome.result.error, undefined);
    assert.strictEqual(
        await readArtifactText(path.join(outputPath, 'a.js')),
        'export { answer } from "package-b/shared.js";\nexport { marker } from "package-b";\n'
    );
    assert.deepStrictEqual(await fileManager.checkReadability(path.join(outputPath, 'shared.js')), {
        isReadable: false
    });
    assert.partialDeepStrictEqual(await readManifest(path.join(outputPath, 'node_modules/package-b')), {
        exports: { './shared.js': { types: './shared.d.ts', import: './shared.js' } }
    });
    assert.strictEqual(await importConsumerArtifact(outputPath), '[42,"bundled"]');
}

async function transitiveBundleConfiguration(projectFolder: string): Promise<PacktoryConfiguration> {
    const sourcesFolder = path.join(projectFolder, 'source');
    await fileManager.writeFile(path.join(sourcesFolder, 'a.js'), 'export { answer, marker } from "./b.js";\n');
    await fileManager.writeFile(path.join(sourcesFolder, 'b.js'), 'export { answer, marker } from "./nested/d.js";\n');
    await fileManager.writeFile(
        path.join(sourcesFolder, 'nested/d.js'),
        'export { answer, marker } from "external-c";\n'
    );
    await fileManager.writeFile(
        path.join(sourcesFolder, 'nested/node_modules/external-c/package.json'),
        JSON.stringify({
            name: 'external-c',
            version: '3.4.5',
            type: 'module',
            exports: './index.js'
        })
    );
    await fileManager.writeFile(
        path.join(sourcesFolder, 'nested/node_modules/external-c/index.js'),
        'export function answer() { return 42; }\nexport const marker = "bundled";\n'
    );
    await fileManager.writeFile(
        path.join(projectFolder, 'node_modules/external-c/package.json'),
        JSON.stringify({
            name: 'external-c',
            version: '9.0.0',
            type: 'module',
            exports: './index.js'
        })
    );
    await fileManager.writeFile(
        path.join(projectFolder, 'node_modules/external-c/index.js'),
        'export function answer() { return 9; }\nexport const marker = "wrong-context";\n'
    );
    return {
        commonPackageSettings: {
            sourcesFolder,
            mainPackageManifest: { type: 'module', dependencies: { 'external-c': '^3.0.0' } },
            publishSettings: { access: 'public' },
            deadCodeElimination: { enabled: false }
        },
        packages: [
            {
                name: 'package-a',
                roots: { main: { javaScript: path.join(sourcesFolder, 'a.js') } },
                bundleDependencies: [ 'package-b' ]
            },
            {
                name: 'package-b',
                roots: { main: { javaScript: path.join(sourcesFolder, 'b.js') } },
                bundleDependencies: [ 'package-d' ]
            },
            {
                name: 'package-d',
                sourcesFolder: path.join(sourcesFolder, 'nested'),
                roots: { main: { javaScript: path.join(sourcesFolder, 'nested/d.js') } }
            }
        ]
    };
}

async function verifyTransitiveVendoredArtifact(projectFolder: string): Promise<void> {
    const outputPath = path.join(projectFolder, 'artifact');
    const outcome = await packPackage(await transitiveBundleConfiguration(projectFolder), {
        packageName: 'package-a',
        format: 'folder',
        outputPath,
        version: '1.2.3',
        vendorDependencies: true
    });
    assert.deepStrictEqual(outcome.result.isOk ? outcome.result.value : outcome.result.error, undefined);
    const targetManifest = await readManifest(outputPath);
    assert.strictEqual(targetManifest.dependencies, undefined);
    const internalManifest = await readManifest(path.join(outputPath, 'node_modules/package-d'));
    assert.deepStrictEqual(internalManifest.dependencies, { 'external-c': '^3.0.0' });
    const externalManifest = await readManifest(path.join(outputPath, 'node_modules/external-c'));
    assert.strictEqual(externalManifest.version, '3.4.5');
    assert.strictEqual(await importConsumerArtifact(outputPath), '[42,"bundled"]');
}

suite('pack bundled dependencies', function () {
    test('promotes implicit shared modules without duplicating them in the consumer', async function () {
        const projectFolder = await fileSystem.promises.mkdtemp(
            path.join(temporaryDirectory(), 'packtory-implicit-sharing-')
        );
        try {
            await verifyImplicitSharingArtifact(projectFolder);
        } finally {
            await fileSystem.promises.rm(projectFolder, { recursive: true, force: true });
        }
    });

    test('retains shared private authoring files and honors duplication consent', async function () {
        const projectFolder = await fileSystem.promises.mkdtemp(path.join(temporaryDirectory(), 'packtory-authoring-'));
        try {
            await verifyDuplicationConsent(projectFolder);
        } finally {
            await fileSystem.promises.rm(projectFolder, { recursive: true, force: true });
        }
    });

    test('vendors external dependencies of transitively bundled internal packages', async function () {
        const projectFolder = await fileSystem.promises.mkdtemp(path.join(temporaryDirectory(), 'packtory-authoring-'));
        try {
            await verifyTransitiveVendoredArtifact(projectFolder);
        } finally {
            await fileSystem.promises.rm(projectFolder, { recursive: true, force: true });
        }
    });
});
