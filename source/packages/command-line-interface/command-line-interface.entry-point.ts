#!/usr/bin/env node

import { pathToFileURL as pathToFileAddress } from 'node:url';
import type {
    CommandLineInterfacePacktoryConfiguration
} from '../../command-line-interface/runner/release-pull-request-configuration-schema.ts';
import { createCommandLineInterface } from '../../command-line-interface/command-line-runtime.entry-point.ts';

async function importPacktoryConfiguration(modulePath: string): Promise<unknown> {
    return import(pathToFileAddress(modulePath).href);
}

const commandLineInterface = createCommandLineInterface(importPacktoryConfiguration);
try {
    await commandLineInterface.run();
} catch (error: unknown) {
    await commandLineInterface.fail(error);
}

// eslint-disable-next-line unicorn/no-exports-in-scripts -- public CLI package types are re-exported from this entry point
export type PacktoryConfiguration = CommandLineInterfacePacktoryConfiguration;
