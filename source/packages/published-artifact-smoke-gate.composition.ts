import fileSystem from 'node:fs';
import { execFile as executeFile, type ExecException as ExecuteFileException } from 'node:child_process';
import { tmpdir as temporaryDirectory } from 'node:os';
import path from 'node:path';
import type {
    PublishedArtifactSmokeGateDependencies,
    SmokeProbeInput
} from '../packtory/published-artifact-smoke-probe.ts';
import { createPublishedArtifactSmokeGate } from '../packtory/published-artifact-smoke-gate.ts';
import type { PublishedArtifactSmokeGate } from '../packtory/package-publication-options.ts';

function outputErrorMessage(standardOutput: string, standardError: string): string | undefined {
    const standardErrorOutput = standardError.trim();
    if (standardErrorOutput.length > 0) {
        return standardErrorOutput;
    }
    const standardOutputOutput = standardOutput.trim();
    return standardOutputOutput.length > 0 ? standardOutputOutput : undefined;
}

function noOutputImportProbeErrorMessage(error: ExecuteFileException, timeoutMilliseconds: number): string {
    if (error.killed === true && error.signal === 'SIGTERM') {
        return `Import probe timed out after ${String(timeoutMilliseconds)} ms without output.`;
    }
    if (typeof error.code === 'number' || typeof error.code === 'string') {
        return `Import probe exited with code ${String(error.code)} without output.`;
    }
    if (error.signal !== undefined) {
        return `Import probe exited from signal ${error.signal} without output.`;
    }
    return error.message;
}

function importProbeErrorMessage(
    error: ExecuteFileException,
    standardOutput: string,
    standardError: string,
    timeoutMilliseconds: number
): string {
    return outputErrorMessage(standardOutput, standardError) ??
        noOutputImportProbeErrorMessage(error, timeoutMilliseconds);
}

async function runImportProbe(input: SmokeProbeInput): Promise<void> {
    const script = `
        try {
            await import(${JSON.stringify(input.specifier)});
        } catch (error) {
            console.error(error instanceof Error ? error.stack ?? error.message : String(error));
            process.exitCode = 1;
        }
    `;
    return new Promise(function (resolve, reject) {
        executeFile(
            process.execPath,
            [ '--experimental-strip-types', '--enable-source-maps', '--input-type=module', '-e', script ],
            { cwd: input.cwd, encoding: 'utf8', timeout: input.timeoutMilliseconds },
            function (error, standardOutput, standardError) {
                if (error === null) {
                    resolve();
                    return;
                }
                reject(
                    new Error(importProbeErrorMessage(error, standardOutput, standardError, input.timeoutMilliseconds))
                );
            }
        );
    });
}

async function linkDirectory(
    sourcePath: string,
    targetPath: string,
    type: PublishedArtifactSmokeGateDependencies['dependencyLinkType']
): Promise<void> {
    await fileSystem.promises.mkdir(path.dirname(targetPath), { recursive: true });
    await fileSystem.promises.symlink(sourcePath, targetPath, type);
}

async function createTemporaryFolder(prefix: string): Promise<string> {
    return await fileSystem.promises.mkdtemp(path.join(temporaryDirectory(), prefix));
}

async function removeFolder(folderPath: string): Promise<void> {
    await fileSystem.promises.rm(folderPath, { recursive: true, force: true });
}

type SmokeGateCompositionOptions = Pick<
    PublishedArtifactSmokeGateDependencies,
    'collectContents' | 'createProject' | 'fileManager' | 'repositoryFolder'
>;

export function composePublishedArtifactSmokeGate(
    options: SmokeGateCompositionOptions
): PublishedArtifactSmokeGate {
    return createPublishedArtifactSmokeGate({
        ...options,
        createTemporaryFolder,
        removeFolder,
        linkDirectory,
        runImportProbe,
        dependencyLinkType: process.platform === 'win32' ? 'junction' : 'dir'
    });
}
