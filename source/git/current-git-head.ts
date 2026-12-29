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
    return async function () {
        const output = await readGitHeadOutput(dependencies);
        const commit = output.trim();
        return commit === '' ? undefined : commit;
    };
}
