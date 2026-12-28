import { validateConfiguration } from '../../configuration/validation.ts';
import type { FileManager } from '../../file-manager/file-manager.ts';
import type { Packtory } from '../../packtory/packtory-results.ts';
import { buildPreviewDocument, type PreviewDocument } from '../../report/preview/preview-document.ts';
import {
    renderHypertextMarkupLanguageReport
} from '../../report/hypertext-markup-language-renderer/hypertext-markup-language-renderer.ts';
import {
    renderFailureOnlyTerminalPreview,
    renderTerminalPreview
} from '../../report/terminal-renderer/terminal-preview-renderer.ts';
import type { ConfigurationLoader } from '../configuration-loader.ts';
import type { TerminalSpinnerRenderer } from '../spinner/terminal-spinner-renderer.ts';
import { createEmptyReport } from './report-persistence.ts';

type Logger = (message: string) => void;

export type PreviewHandlerDependencies = {
    readonly log: Logger;
    readonly pageOutput: (content: string) => Promise<void>;
    readonly openFile: (filePath: string) => Promise<boolean>;
    readonly createTemporaryFilePath: () => string;
    readonly packtory: Pick<Packtory, 'buildAndPublishAll'>;
    readonly spinnerRenderer: Pick<TerminalSpinnerRenderer, 'stopAll'>;
    readonly configurationLoader: ConfigurationLoader;
    readonly fileManager: Pick<FileManager, 'readFile' | 'writeFile'>;
    readonly flags: { readonly open: boolean; readonly packageName: string | undefined; readonly allFiles: boolean; };
};

async function renderOpenedReport(
    dependencies: Pick<PreviewHandlerDependencies, 'createTemporaryFilePath' | 'fileManager' | 'log' | 'openFile'>,
    document: PreviewDocument
): Promise<void> {
    const filePath = dependencies.createTemporaryFilePath();
    await dependencies.fileManager.writeFile(filePath, renderHypertextMarkupLanguageReport(document));
    const opened = await dependencies.openFile(filePath);
    if (!opened) {
        dependencies.log(filePath);
    }
}

async function renderInlinePreview(
    dependencies: Pick<PreviewHandlerDependencies, 'log' | 'pageOutput'>,
    document: PreviewDocument
): Promise<void> {
    if (document.previewable) {
        await dependencies.pageOutput(renderTerminalPreview(document));
    } else {
        dependencies.log(renderFailureOnlyTerminalPreview(document).trimEnd());
    }
}

async function renderDocument(dependencies: PreviewHandlerDependencies, document: PreviewDocument): Promise<void> {
    if (dependencies.flags.open) {
        await renderOpenedReport(dependencies, document);
        return;
    }
    await renderInlinePreview(dependencies, document);
}

function unknownPackage(configuration: unknown, packageName: string | undefined): boolean {
    if (packageName === undefined) {
        return false;
    }
    const validated = validateConfiguration(configuration);
    return validated.isOk && validated.value.packtoryConfiguration.packages.every(function (entry) {
        return entry.name !== packageName;
    });
}

async function preview(dependencies: PreviewHandlerDependencies): Promise<number> {
    const { packtory, spinnerRenderer, configurationLoader, fileManager } = dependencies;
    const configuration = await configurationLoader.load();
    if (unknownPackage(configuration, dependencies.flags.packageName)) {
        dependencies.log(`Package "${dependencies.flags.packageName}" is not configured`);
        return 1;
    }
    const outcome = await packtory.buildAndPublishAll(configuration, {
        dryRun: true,
        stage: false,
        collectReport: true
    });
    spinnerRenderer.stopAll();
    const document = await buildPreviewDocument({
        report: outcome.getReport() ?? createEmptyReport(),
        result: outcome.result,
        dryRun: true,
        fileManager
    });
    await renderDocument(dependencies, {
        ...document,
        selectedPackage: dependencies.flags.packageName,
        allFiles: dependencies.flags.allFiles
    });
    return outcome.result.isErr ? 1 : 0;
}

export async function runPreviewHandler(dependencies: PreviewHandlerDependencies): Promise<number> {
    try {
        return await preview(dependencies);
    } finally {
        dependencies.spinnerRenderer.stopAll();
    }
}
