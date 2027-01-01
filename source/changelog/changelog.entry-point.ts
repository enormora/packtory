import { createPrLogEngine as createLibraryEngine } from '@pr-log/core';
import {
    createChildProcessGitCommandExecutor,
    createGitCommandRunner,
    spawnChildProcessGitCommand
} from '../git/git-command.ts';
import {
    createPullRequestLogEngineFactory,
    type PullRequestLogEngine,
    type PullRequestLogEngineOptions
} from './pull-request-log.ts';
import { createPullRequestManifestFieldsReader } from './pull-request-manifest-history.ts';

export function createNodePullRequestLogEngine(
    options: Readonly<PullRequestLogEngineOptions>
): PullRequestLogEngine {
    const runGitCommand = createGitCommandRunner(createChildProcessGitCommandExecutor(spawnChildProcessGitCommand));
    const createEngine = createPullRequestLogEngineFactory(createLibraryEngine, function (repositoryFolder) {
        return createPullRequestManifestFieldsReader({ runGitCommand, repositoryFolder });
    });
    return createEngine(options);
}
