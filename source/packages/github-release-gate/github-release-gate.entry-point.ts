#!/usr/bin/env node

import { execFile as executeFile } from 'node:child_process';
import fileSystem from 'node:fs';
import path from 'node:path';
import { pathToFileURL as pathToFileAddress } from 'node:url';
import { createFileManager } from '../../file-manager/node-file-manager.ts';
import {
    runGitHubReleaseGate,
    type GitHubReleaseGateRunnerDependencies
} from '../../github-release-gate/command-line-interface-runner.ts';
import { createGitCheckoutHeadReader } from '../../github-release-gate/git-checkout-head.ts';

const gitCommandTimeoutMilliseconds = 5000;

type UnknownFunction = (...inputArguments: readonly unknown[]) => unknown;

type ConfigurationModule = Readonly<Record<PropertyKey, unknown>>;

function isFunction(value: unknown): value is UnknownFunction {
    return typeof value === 'function';
}

function isConfigurationModule(value: unknown): value is ConfigurationModule {
    return value !== null && typeof value === 'object';
}

function unwrapConfigurationModule(module: ConfigurationModule): unknown {
    if (Object.hasOwn(module, 'configuration')) {
        return module.configuration;
    }

    if (Object.hasOwn(module, 'buildConfiguration')) {
        const { buildConfiguration } = module;
        if (isFunction(buildConfiguration)) {
            return buildConfiguration();
        }

        throw new Error('Named export of "buildConfiguration" config file is not a function');
    }

    throw new Error('Config file doesn’t have a named export "configuration" nor "buildConfiguration"');
}

function getEnvironmentVariable(variableName: string): string | undefined {
    const value = process.env[variableName];
    return value === undefined || value.length === 0 ? undefined : value;
}

async function loadPacktoryConfigurationFromCwd(): Promise<unknown> {
    const configurationFilePath = path.join(process.cwd(), 'packtory.config.js');
    // The ESM loader rejects Windows absolute paths (it reads "C:" as a
    // URL scheme), so import a file:// URL instead of a plain path.
    const module: unknown = await import(pathToFileAddress(configurationFilePath).href);

    if (!isConfigurationModule(module)) {
        throw new Error('Invalid config file');
    }

    return unwrapConfigurationModule(module);
}

function createDependencies(): GitHubReleaseGateRunnerDependencies {
    const fileManager = createFileManager({ hostFileSystem: fileSystem.promises });
    const executableSearchPath = process.env.PATH ?? (process.platform === 'win32' ? '' : '/usr/bin:/bin');
    return {
        async analyzeReleaseAgainstLatestPublished(configuration) {
            const { analyzeReleaseAgainstLatestPublished } = await import('../packtory/packtory.entry-point.ts');
            return analyzeReleaseAgainstLatestPublished(configuration);
        },
        fetch,
        fileManager,
        getEnvironmentVariable,
        loadPacktoryConfiguration: loadPacktoryConfigurationFromCwd,
        now() {
            return new Date();
        },
        readCurrentGitHead: createGitCheckoutHeadReader({
            fileManager,
            async readGitOutput(gitExecutable, commandArguments) {
                return await new Promise(function (resolve, reject) {
                    executeFile(gitExecutable, commandArguments, {
                        encoding: 'utf8',
                        timeout: gitCommandTimeoutMilliseconds
                    }, function (error, standardOutput) {
                        if (error === null) {
                            resolve(standardOutput);
                            return;
                        }
                        reject(new Error('Git command failed', { cause: error }));
                    });
                });
            },
            repositoryFolder: process.cwd(),
            platform: process.platform,
            executableSearchPath
        }),
        standardOutputWrite(message) {
            process.stdout.write(`${message}\n`);
        }
    };
}

process.exitCode = await (async function () {
    try {
        await runGitHubReleaseGate(createDependencies());

        return 0;
    } catch (error) {
        process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
        return 1;
    }
})();
