import { fake } from 'sinon';
import type { ConfigurationLoader } from '../command-line-interface/configuration-loader.ts';
import type { TerminalSpinnerRenderer } from '../command-line-interface/spinner/terminal-spinner-renderer.ts';

export function createSpinnerRendererStub(): Pick<TerminalSpinnerRenderer, 'stopAll'> {
    return { stopAll: fake() };
}

export function createConfigurationLoaderStub(): ConfigurationLoader {
    return { load: fake.resolves({}) };
}
