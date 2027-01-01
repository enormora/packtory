import assert from 'node:assert';
import { suite, test } from 'mocha';
import { fake, type SinonSpy } from 'sinon';
import { Result } from 'true-myth';
import { configurationError } from '../../packtory/operation-failures.ts';
import type { Packtory } from '../../packtory/packtory-results.ts';
import { createFakeFileManager } from '../../test-libraries/fake-file-manager.ts';
import {
    createConfigurationLoaderStub,
    createSpinnerRendererStub
} from '../../test-libraries/handler-stub-fixtures.ts';
import { runPreviewHandler, type PreviewHandlerDependencies } from './preview-handler.ts';

type BuildOutcome = Awaited<ReturnType<Packtory['buildAndPublishAll']>>;

function packtoryStub(outcome: BuildOutcome): PreviewHandlerDependencies['packtory'] {
    return { buildAndPublishAll: fake.resolves(outcome) };
}

function emptyOutcome(overrides: Partial<BuildOutcome> = {}): BuildOutcome {
    return {
        getReport() {
            return undefined;
        },
        result: Result.ok([]),
        ...overrides
    };
}

suite('preview-handler', function () {
    test('runPreviewHandler returns 0 on success and pages the inline terminal preview', async function () {
        const pageSpy: SinonSpy = fake.resolves(undefined);

        const code = await runPreviewHandler({
            log() {
                return undefined;
            },
            pageOutput: pageSpy,
            openFile: fake.resolves(true),
            createTemporaryFilePath() {
                return '/var/folders/preview.html';
            },
            packtory: packtoryStub(emptyOutcome()),
            spinnerRenderer: createSpinnerRendererStub(),
            configurationLoader: createConfigurationLoaderStub(),
            fileManager: createFakeFileManager(),
            flags: { open: false, packageName: undefined, allFiles: false }
        });

        assert.strictEqual(code, 0);
        assert.strictEqual(pageSpy.callCount, 1);
    });

    test('runPreviewHandler stops the spinners before paging the preview', async function () {
        const events: string[] = [];

        await runPreviewHandler({
            log() {
                return undefined;
            },
            async pageOutput() {
                events.push('page');
            },
            openFile: fake.resolves(true),
            createTemporaryFilePath() {
                return '/var/folders/preview.html';
            },
            packtory: packtoryStub(emptyOutcome()),
            spinnerRenderer: {
                stopAll() {
                    events.push('stop');
                }
            },
            configurationLoader: createConfigurationLoaderStub(),
            fileManager: createFakeFileManager(),
            flags: { open: false, packageName: undefined, allFiles: false }
        });

        assert.deepStrictEqual(events, [ 'stop', 'page', 'stop' ]);
    });

    test('runPreviewHandler returns 1 when the build fails', async function () {
        const result = Result.err(configurationError([ 'Invalid configuration' ]));
        const outcome = emptyOutcome({ result });
        const code = await runPreviewHandler({
            log() {
                return undefined;
            },
            pageOutput: fake.resolves(undefined),
            openFile: fake.resolves(true),
            createTemporaryFilePath() {
                return '/var/folders/preview.html';
            },
            packtory: packtoryStub(outcome),
            spinnerRenderer: createSpinnerRendererStub(),
            configurationLoader: createConfigurationLoaderStub(),
            fileManager: createFakeFileManager(),
            flags: { open: false, packageName: undefined, allFiles: false }
        });

        assert.strictEqual(code, 1);
    });

    test('runPreviewHandler writes the HTML report to a temporary file when the open flag is set', async function () {
        const fileManager = createFakeFileManager();
        const openSpy: SinonSpy = fake.resolves(true);

        await runPreviewHandler({
            log() {
                return undefined;
            },
            pageOutput: fake.resolves(undefined),
            openFile: openSpy,
            createTemporaryFilePath() {
                return '/var/folders/preview.html';
            },
            packtory: packtoryStub(emptyOutcome()),
            spinnerRenderer: createSpinnerRendererStub(),
            configurationLoader: createConfigurationLoaderStub(),
            fileManager,
            flags: { open: true, packageName: undefined, allFiles: false }
        });

        assert.strictEqual(openSpy.callCount, 1);
        assert.strictEqual(fileManager.getWriteFileCallCount(), 1);
        assert.strictEqual(fileManager.getWriteFileCall(0).filePath, '/var/folders/preview.html');
    });

    test('runPreviewHandler logs the temporary file path when openFile reports failure', async function () {
        const messages: string[] = [];

        await runPreviewHandler({
            log(message) {
                messages.push(message);
            },
            pageOutput: fake.resolves(undefined),
            openFile: fake.resolves(false),
            createTemporaryFilePath() {
                return '/var/folders/preview.html';
            },
            packtory: packtoryStub(emptyOutcome()),
            spinnerRenderer: createSpinnerRendererStub(),
            configurationLoader: createConfigurationLoaderStub(),
            fileManager: createFakeFileManager(),
            flags: { open: true, packageName: undefined, allFiles: false }
        });

        assert.deepStrictEqual(messages, [ '/var/folders/preview.html' ]);
    });
});
