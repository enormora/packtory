import path from 'node:path';
import { isPlainObject } from 'remeda';
import { normalizePublishedConfiguration } from './published-configuration.ts';

export type ConfigurationLoaderDependencies = {
    readonly currentWorkingDirectory: string;
    importModule: (modulePath: string) => Promise<unknown>;
};

export type ConfigurationLoader = {
    load: () => Promise<unknown>;
};

type UnknownFunction = (...inputArguments: readonly unknown[]) => unknown;

function isFunction(value: unknown): value is UnknownFunction {
    return typeof value === 'function';
}

function unwrapPublishedConfigurationModule(module: Readonly<Record<PropertyKey, unknown>>): unknown {
    if (module.config !== undefined) {
        return module.config;
    }
    if (module.buildConfig !== undefined) {
        const { buildConfig: buildPublishedConfiguration } = module;
        if (isFunction(buildPublishedConfiguration)) {
            return buildPublishedConfiguration();
        }
        throw new Error('Published configuration builder is not a function');
    }

    throw new Error('Config file doesn’t have a named export "configuration" nor "buildConfiguration"');
}

function unwrapConfigurationModule(module: Readonly<Record<PropertyKey, unknown>>): unknown {
    if (module.configuration !== undefined) {
        return module.configuration;
    }

    if (module.buildConfiguration !== undefined) {
        const { buildConfiguration } = module;
        if (isFunction(buildConfiguration)) {
            return buildConfiguration();
        }

        throw new Error('Named export of "buildConfiguration" config file is not a function');
    }

    return unwrapPublishedConfigurationModule(module);
}

async function loadConfigurationModule(
    configurationFilePath: string,
    importModule: (modulePath: string) => Promise<unknown>
): Promise<unknown> {
    const module = await importModule(configurationFilePath);

    if (!isPlainObject(module)) {
        throw new Error('Invalid config file');
    }

    return normalizePublishedConfiguration(await unwrapConfigurationModule(module));
}

export function createConfigurationLoader(dependencies: ConfigurationLoaderDependencies): ConfigurationLoader {
    const { currentWorkingDirectory, importModule } = dependencies;

    async function loadPacktoryConfiguration(): Promise<unknown> {
        const configurationFilePath = path.join(currentWorkingDirectory, 'packtory.config.js');
        return loadConfigurationModule(configurationFilePath, importModule);
    }

    return { load: loadPacktoryConfiguration };
}
