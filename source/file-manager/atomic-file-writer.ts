import type { FileManager } from './file-manager.ts';

type AtomicFileWriterDependencies = Pick<FileManager, 'removeFile' | 'writeFile'> & {
    readonly replaceFile: (source: string, destination: string) => Promise<void>;
    readonly temporaryPathFor: (destination: string) => string;
};

export function createAtomicFileWriter(dependencies: AtomicFileWriterDependencies): FileManager['writeFile'] {
    return async function (destination, content) {
        const temporaryPath = dependencies.temporaryPathFor(destination);
        try {
            await dependencies.writeFile(temporaryPath, content);
            await dependencies.replaceFile(temporaryPath, destination);
        } catch (error: unknown) {
            await dependencies.removeFile(temporaryPath);
            throw error;
        }
    };
}
