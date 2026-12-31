import type { GitCommandRunner } from './git-command.ts';

type ToolCheckout = {
    readonly toolFolder: string;
    readonly runGitCommand: GitCommandRunner;
};

function cleanRevision(status: string): string {
    const lines = status.trimEnd().split('\n');
    const revision = lines
        .find(function (line) {
            return line.startsWith('# branch.oid ');
        })
        ?.slice('# branch.oid '.length);
    if (
        revision === undefined || !/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/u.test(revision) || lines.some(function (line) {
            return !line.startsWith('# ');
        })
    ) {
        throw new Error('Packtory analysis cache requires a clean tool checkout');
    }
    return revision;
}

export async function readToolCheckoutRevision(tool: ToolCheckout): Promise<string> {
    const { standardOutput } = await tool.runGitCommand('git', [
        '-C',
        tool.toolFolder,
        'status',
        '--porcelain=v2',
        '--branch',
        '--untracked-files=all',
        '--',
        ':(top)source',
        ':(top)package.json',
        ':(top)package-lock.json',
        ':(top)patches'
    ]);
    return cleanRevision(standardOutput);
}
