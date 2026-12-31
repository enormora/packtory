type GitCommandRunner = (
    command: string,
    commandArguments: readonly string[]
) => Promise<{ readonly standardOutput: string; readonly standardError: string; }>;

export type CurrentGitHeadReader = () => Promise<string | undefined>;

type CurrentGitHeadReaderDependencies = {
    readonly runGitCommand: GitCommandRunner;
    readonly repositoryFolder: string;
};

async function readGitHeadOutput(dependencies: CurrentGitHeadReaderDependencies): Promise<string> {
    try {
        const { standardOutput } = await dependencies.runGitCommand(
            'git',
            [ '-C', dependencies.repositoryFolder, 'rev-parse', '--verify', 'HEAD' ]
        );
        return standardOutput;
    } catch {
        return '';
    }
}

export function createCurrentGitHeadReader(dependencies: CurrentGitHeadReaderDependencies): CurrentGitHeadReader {
    let pending: Promise<string> | null = null;
    async function readHead(): Promise<string> {
        try {
            return await readGitHeadOutput(dependencies);
        } finally {
            pending = null;
        }
    }
    return async function () {
        const current = pending ?? readHead();
        pending = current;
        const output = await current;
        const commit = output.trim();
        return commit === '' ? undefined : commit;
    };
}
