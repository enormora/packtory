#!/usr/bin/env node

import fileSystem from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { createPrLogEngine as createLibraryEngine } from '@pr-log/core';
import type {
    CommandLineInterfacePacktoryConfiguration
} from '../../command-line-interface/runner/release-pull-request-configuration.ts';
import { isTerminal } from '../../common/terminal.ts';
import { createPullRequestLogEngineFactory } from '../../changelog/pull-request-log.ts';
import { createClock } from '../../common/clock.ts';
import { createLineSpinnerRenderer } from '../../command-line-interface/spinner/line-spinner-renderer.ts';
import { createOneTimePasswordPrompt } from '../../command-line-interface/one-time-password-prompt.ts';
import { createFileManager } from '../../file-manager/node-file-manager.ts';
import { createCommandLineInterfaceRunner } from '../../command-line-interface/runner/runner.ts';
import {
    createTerminalSpinnerRenderer,
    type TerminalSpinnerRenderer
} from '../../command-line-interface/spinner/terminal-spinner-renderer.ts';
import { createWorkerSpinnerBackend } from '../../command-line-interface/spinner/spinner-worker-backend.ts';
import { createConfigurationLoader } from '../../command-line-interface/configuration-loader.ts';
import {
    createDefaultPreviewInputOutput
} from '../../command-line-interface/preview-input-output/preview-input-output.ts';
import { createGitHubReleaseClient } from '../../command-line-interface/runner/github-release-client.ts';
import {
    createReleasePullRequestGitHubClient
} from '../../command-line-interface/runner/release-pull-request-github-client.ts';
import { readContinuousIntegrationEnvironment } from '../../bundle-emitter/repository-coherence.ts';
import { createPacktoryRuntime } from '../../packtory/packtory-runtime.entry-point.ts';
import { createPullRequestLabelVersionSourceResolver } from './pull-request-label-versioning.ts';
import { awaitSpinnerWorkerTermination, createBootedSpinnerRuntime } from './spinner-boot.entry-point.ts';

type CommandLineInterface = { readonly run: () => Promise<void>; readonly fail: (error: unknown) => Promise<void>; };

function isPackageInformation(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parsePackageInformation(content: string): Record<string, unknown> {
    const parsed: unknown = JSON.parse(content);
    if (isPackageInformation(parsed)) {
        return parsed;
    }
    throw new Error('package.json must contain an object');
}

function createSpinnerRenderer(): TerminalSpinnerRenderer {
    if (!isTerminal(process.stdout)) {
        return createLineSpinnerRenderer({ log: console.log });
    }

    return createTerminalSpinnerRenderer({
        backend: createWorkerSpinnerBackend({ runtime: createBootedSpinnerRuntime() })
    });
}

function setExitCode(exitCode: number): void {
    process.exitCode = exitCode;
}

function createCommandLineInterface(
    importModule: (modulePath: string) => Promise<unknown>
): CommandLineInterface {
    const createPullRequestLogEngine = createPullRequestLogEngineFactory(createLibraryEngine);

    const spinnerRenderer = createSpinnerRenderer();

    const clock = createClock();

    const fileManager = createFileManager({ hostFileSystem: fileSystem.promises });

    const workingDirectory = process.cwd();

    const previewInputOutput = createDefaultPreviewInputOutput({
        async openFile(filePath) {
            const { default: open } = await import('open');
            await open(filePath, { wait: false });
        },
        shell: process.env.SHELL,
        pager: process.env.PAGER,
        standardOutputIsTerminal: isTerminal(process.stdout)
    });

    async function readPackageInformation(): Promise<Record<string, unknown>> {
        return parsePackageInformation(await fileManager.readFile(path.join(workingDirectory, 'package.json')));
    }

    const { packtory, progressBroadcaster } = createPacktoryRuntime({
        promptForOneTimePassword: createOneTimePasswordPrompt({
            clock,
            isInteractiveTerminal() {
                return isTerminal(process.stdin) && isTerminal(process.stdout);
            },
            stopSpinner() {
                spinnerRenderer.stopAll();
            },
            createInterface() {
                return readline.createInterface({
                    input: process.stdin,
                    output: process.stdout
                });
            }
        }),
        continuousIntegrationEnvironment: readContinuousIntegrationEnvironment(process.env),
        resolveVersionSource: createPullRequestLabelVersionSourceResolver({
            createPullRequestLogEngine,
            readEnvironmentVariable(name) {
                return process.env[name];
            },
            readPackageInformation,
            workingDirectory
        })
    });

    const commandLinerInterfaceRunner = createCommandLineInterfaceRunner({
        createPullRequestLogEngine,
        createGitHubReleaseClient(context) {
            return createGitHubReleaseClient({ ...context, fetch });
        },
        createReleasePullRequestGitHubClient(context) {
            return createReleasePullRequestGitHubClient({ ...context, fetch });
        },
        currentDate() {
            return new Date(clock.getCurrentTimeInMilliseconds());
        },
        packtory,
        progressBroadcaster: progressBroadcaster.consumer,
        spinnerRenderer,
        configurationLoader: createConfigurationLoader({ currentWorkingDirectory: workingDirectory, importModule }),
        fileManager,
        async pageOutput(content) {
            const didPage = await previewInputOutput.pagePreviewOutput(content);
            if (!didPage) {
                console.log(content);
            }
        },
        openFile: previewInputOutput.openPreviewFile,
        createTemporaryFilePath: previewInputOutput.createTemporaryPreviewHypertextMarkupLanguagePath,
        readEnvironmentVariable(name) {
            return process.env[name];
        },
        readPackageInformation,
        async sleep(milliseconds) {
            await delay(milliseconds);
        },
        workingDirectory,
        log: console.log
    });

    return {
        async run() {
            const exitCode = await commandLinerInterfaceRunner.run(process.argv);
            setExitCode(exitCode);
            spinnerRenderer.stopAll();
            await awaitSpinnerWorkerTermination();
        },
        async fail(error: unknown) {
            spinnerRenderer.stopAll();
            console.log(error);
            process.exitCode = 1;
            await awaitSpinnerWorkerTermination();
        }
    };
}

async function importPacktoryConfiguration(modulePath: string): Promise<unknown> {
    return import(modulePath);
}

const commandLineInterface = createCommandLineInterface(importPacktoryConfiguration);
try {
    await commandLineInterface.run();
} catch (error: unknown) {
    await commandLineInterface.fail(error);
}

// eslint-disable-next-line unicorn/no-exports-in-scripts -- public CLI package types are re-exported from this entry point
export type PacktoryConfiguration = CommandLineInterfacePacktoryConfiguration;
