import path from 'node:path';
import { pathToFileURL as pathToFileAddress } from 'node:url';
import { hasProp as hasProperty, isPlainObject } from 'remeda';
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
    if (hasProperty(module, 'config')) {
        return module.config;
    }
    if (hasProperty(module, 'buildConfig')) {
        const { buildConfig: buildPublishedConfiguration } = module;
        if (isFunction(buildPublishedConfiguration)) {
            return buildPublishedConfiguration();
        }
        throw new Error('Published configuration builder is not a function');
    }

    throw new Error('Config file doesn’t have a named export "configuration" nor "buildConfiguration"');
}

function unwrapConfigurationModule(module: Readonly<Record<PropertyKey, unknown>>): unknown {
    if (hasProperty(module, 'configuration')) {
        return module.configuration;
    }

    if (hasProperty(module, 'buildConfiguration')) {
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
        // The ESM loader rejects Windows absolute paths (it reads "C:" as a
        // URL scheme), so hand it a file:// URL instead of a plain path.
        return loadConfigurationModule(pathToFileAddress(configurationFilePath).href, importModule);
    }

    return { load: loadPacktoryConfiguration };
}
