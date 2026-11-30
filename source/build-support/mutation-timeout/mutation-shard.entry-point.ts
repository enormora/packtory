import fileSystem from 'node:fs';
import { matchesGlob } from 'node:path';
import { z } from 'zod/mini';
import { createFileManager } from '../../file-manager/file-manager.ts';
import {
    createChildProcessGitCommandExecutor,
    createGitCommandRunner,
    spawnChildProcessGitCommand
} from '../../git/git-command.ts';

function selectedByMutationPatterns(filePath: string, patterns: readonly string[]): boolean {
    return patterns.reduce(function (selected, pattern) {
        const exclude = pattern.startsWith('!');
        return matchesGlob(filePath, exclude ? pattern.slice(1) : pattern) ? !exclude : selected;
    }, false);
}

const firstArgumentIndex = 2;
const [ shardIndexArgument, shardCountArgument ] = process.argv.slice(firstArgumentIndex);
const shardIndex = Number(shardIndexArgument);
const shardCount = Number(shardCountArgument);
if (
    !Number.isSafeInteger(shardIndex) || !Number.isSafeInteger(shardCount) || shardIndex < 0 ||
    shardIndex >= shardCount
) {
    throw new RangeError('Provide a zero-based mutation shard index and the total shard count');
}

const { readFile: readConfiguration } = createFileManager({ hostFileSystem: fileSystem.promises });
const configuration = z.object({ mutate: z.array(z.string()) })
    .parse(JSON.parse(await readConfiguration('stryker.config.json')));
const runGit = createGitCommandRunner(createChildProcessGitCommandExecutor(spawnChildProcessGitCommand));
const { standardOutput } = await runGit('git', [ 'ls-files', '-z', '--', 'source' ]);
const filePaths = standardOutput
    .split('\0')
    .filter(function (filePath) {
        return selectedByMutationPatterns(filePath, configuration.mutate);
    });
const shard = filePaths.filter(function (_filePath, index) {
    return index % shardCount === shardIndex;
});

if (shard.length === 0) {
    throw new Error(`No mutation files selected for shard ${shardIndex}`);
}
process.stdout.write(shard.join(','));
