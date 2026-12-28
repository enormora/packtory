import { fake } from 'sinon';
import { Result } from 'true-myth';
import type { Packtory } from '../packtory/packtory-results.ts';
import type { ConfigurationLoader } from '../command-line-interface/configuration-loader.ts';
import type { TerminalSpinnerRenderer } from '../command-line-interface/spinner/terminal-spinner-renderer.ts';
import { createFakeFileManager, type FakeFileManager } from './fake-file-manager.ts';

type BuildOutcome = Awaited<ReturnType<Packtory['buildAndPublishAll']>>;

export function spinnerRendererStub(): Pick<TerminalSpinnerRenderer, 'stopAll'> {
    return { stopAll: fake() };
}

export function configurationLoaderStub(): ConfigurationLoader {
    return { load: fake.resolves({}) };
}

export function fileManagerStub(): FakeFileManager {
    return createFakeFileManager();
}

export function packtoryStub(outcome: BuildOutcome): Pick<Packtory, 'buildAndPublishAll'> {
    return { buildAndPublishAll: fake.resolves(outcome) };
}

export function buildOutcome(overrides: Partial<BuildOutcome> = {}): BuildOutcome {
    return {
        getReport() {
            return undefined;
        },
        result: Result.ok([]),
        ...overrides
    };
}
