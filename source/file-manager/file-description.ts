type BaseDescription<TContent = string> = {
    readonly content: TContent;
    readonly isExecutable: boolean;
};

export type FileDescription<TContent = string> = BaseDescription<TContent> & {
    readonly filePath: string;
};

export type ArchiveFileDescription = FileDescription<Buffer | string>;

export type TransferableFileDescription = BaseDescription & {
    readonly inputFilePath: string;
    readonly targetFilePath: string;
};

export function createFileDescription(filePath: string, content = '', isExecutable = false): FileDescription {
    return { filePath, content, isExecutable };
}
