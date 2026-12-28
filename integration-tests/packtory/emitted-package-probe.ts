import path from 'node:path';
import { execFile as executeFile } from 'node:child_process';
import fileSystem from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir as temporaryDirectory } from 'node:os';
import { pathToFileURL as pathToFileAddress } from 'node:url';
import type { AnalyzedBundle } from '../../source/dead-code-eliminator/analyzed-bundle.ts';
import { createFileManager } from '../../source/file-manager/node-file-manager.ts';

type EmittedPackageFiles = Pick<AnalyzedBundle, 'contents'>;
type EmittedPackage = { readonly analyzedBundle: EmittedPackageFiles; };

async function writeAnalyzedPackage(analyzedBundle: EmittedPackageFiles): Promise<string> {
    const fileManager = createFileManager({ hostFileSystem: fileSystem.promises });
    const packageFolder = await mkdtemp(
        path.join(temporaryDirectory(), 'packtory-dead-code-elimination-import-repair-')
    );
    await fileManager.writeFile(path.join(packageFolder, 'package.json'), '{"type":"module"}\n');
    for (const resource of analyzedBundle.contents) {
        await fileManager.writeFile(
            path.join(packageFolder, resource.fileDescription.targetFilePath),
            resource.fileDescription.content
        );
    }
    return packageFolder;
}

async function runNodeProbe(script: string, timeoutMilliseconds: number): Promise<unknown> {
    return new Promise<unknown>(function (resolve, reject) {
        executeFile(
            process.execPath,
            [ '--experimental-strip-types', '--enable-source-maps', '--input-type=module', '-e', script ],
            {
                cwd: process.cwd(),
                encoding: 'utf8',
                timeout: timeoutMilliseconds
            },
            function (error, standardOutput) {
                if (error instanceof Error) {
                    reject(error);
                    return;
                }
                try {
                    resolve(JSON.parse(standardOutput));
                } catch (parseError: unknown) {
                    reject(parseError instanceof Error ? parseError : new Error(String(parseError)));
                }
            }
        );
    });
}

function importScript(entryAddress: string): string {
    return `const module = await import(${
        JSON.stringify(entryAddress)
    }); console.log(JSON.stringify(await module.api()));`;
}

function importOnlyScript(entryAddress: string): string {
    return `await import(${JSON.stringify(entryAddress)}); console.log(JSON.stringify("ok"));`;
}

async function linkProjectDependencies(packageFolder: string): Promise<void> {
    const dependencyLinkType = process.platform === 'win32' ? 'junction' : 'dir';
    await fileSystem.promises.symlink(
        path.join(process.cwd(), 'node_modules'),
        path.join(packageFolder, 'node_modules'),
        dependencyLinkType
    );
}

export async function runEmittedPackageApplicationProgrammingInterface(
    resolvedPackage: EmittedPackage,
    targetFilePath: string
): Promise<unknown> {
    const packageFolder = await writeAnalyzedPackage(resolvedPackage.analyzedBundle);
    try {
        const probeScript = importScript(pathToFileAddress(path.join(packageFolder, targetFilePath)).href);
        return await runNodeProbe(probeScript, 3000);
    } finally {
        await rm(packageFolder, { recursive: true, force: true });
    }
}

export async function importEmittedPackageEntry(
    analyzedBundle: EmittedPackageFiles,
    targetFilePath: string
): Promise<void> {
    const packageFolder = await writeAnalyzedPackage(analyzedBundle);
    try {
        const probeScript = importOnlyScript(pathToFileAddress(path.join(packageFolder, targetFilePath)).href);
        await runNodeProbe(probeScript, 3000);
    } finally {
        await rm(packageFolder, { recursive: true, force: true });
    }
}

export async function observeEmittedPackageExports(
    analyzedBundle: EmittedPackageFiles,
    targetFilePath: string
): Promise<unknown> {
    const packageFolder = await writeAnalyzedPackage(analyzedBundle);
    try {
        const address = pathToFileAddress(path.join(packageFolder, targetFilePath)).href;
        return await runNodeProbe(
            `const module = await import(${JSON.stringify(address)}); console.log(JSON.stringify(module));`,
            3000
        );
    } finally {
        await rm(packageFolder, { recursive: true, force: true });
    }
}

export async function importEmittedPackageEntryWithProjectDependencies(
    analyzedBundle: EmittedPackageFiles,
    targetFilePath: string
): Promise<void> {
    const packageFolder = await writeAnalyzedPackage(analyzedBundle);
    try {
        await linkProjectDependencies(packageFolder);
        const probeScript = importOnlyScript(pathToFileAddress(path.join(packageFolder, targetFilePath)).href);
        await runNodeProbe(probeScript, 60_000);
    } finally {
        await rm(packageFolder, { recursive: true, force: true });
    }
}
