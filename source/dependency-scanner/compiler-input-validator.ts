import { AsyncLocalStorage } from 'node:async_hooks';
import { reuseFileRead, type FileManager } from '../file-manager/file-manager.ts';
import { compilerInputsAreCurrent, type CompilerInputs } from './compiler-inputs.ts';

export type AnalysisInputScope = <Result>(analyze: () => Promise<Result>) => Promise<Result>;
export type CompilerInputValidator = {
    readonly run: AnalysisInputScope;
    readonly isCurrent: (inputs: CompilerInputs) => Promise<boolean>;
};
type CheckCompilerInputs = (inputs: CompilerInputs) => Promise<boolean>;

function createScopedInputCheck(fileManager: FileManager): CheckCompilerInputs {
    const snapshotFiles = {
        ...fileManager,
        readFile: reuseFileRead(fileManager.readFile),
        checkDirectory: reuseFileRead(fileManager.checkDirectory),
        listDirectoryEntries: reuseFileRead(fileManager.listDirectoryEntries),
        getRealPath: reuseFileRead(fileManager.getRealPath)
    };
    const results = new Map<string, Promise<boolean>>();
    return async function (inputs) {
        const key = JSON.stringify(inputs);
        const previous = results.get(key);
        if (previous !== undefined) {
            return previous;
        }
        const result = compilerInputsAreCurrent(snapshotFiles, inputs);
        results.set(key, result);
        return result;
    };
}

export function createCompilerInputValidator(fileManager: FileManager): CompilerInputValidator {
    const sessions = new AsyncLocalStorage<CheckCompilerInputs>();
    return {
        async run(analyze) {
            return sessions.run(createScopedInputCheck(fileManager), analyze);
        },
        async isCurrent(inputs) {
            const check = sessions.getStore();
            return check === undefined ? compilerInputsAreCurrent(fileManager, inputs) : check(inputs);
        }
    };
}
