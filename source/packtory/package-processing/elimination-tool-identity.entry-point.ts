import { execFile } from 'node:child_process';
import { fileURLToPath as fileUrlToPath } from 'node:url';
import parserManifest from 'oxc-parser/package.json' with { type: 'json' };
import { ts } from 'ts-morph';
import typeScriptMorphManifest from 'ts-morph/package.json' with { type: 'json' };
import type { GitCommandRunner } from '../../git/git-command.ts';
import { readToolCheckoutRevision } from '../../git/tool-checkout-revision.ts';

const runGitCommand: GitCommandRunner = async function (command, args) {
    return new Promise(function (resolve, reject) {
        execFile(command, Array.from(args), function (error, standardOutput, standardError) {
            if (error === null) {
                resolve({ standardOutput, standardError });
            } else {
                reject(new Error('Cannot read Packtory tool checkout status', { cause: error }));
            }
        });
    });
};

export function createEliminationToolIdentity(resolveVersions: () => Promise<string>): () => Promise<string> {
    const toolFolder = fileUrlToPath(new URL('.', import.meta.url));
    async function read(): Promise<string> {
        const versions = await resolveVersions();
        const revision = import.meta.url.endsWith('.ts') || versions.includes('-dev')
            ? await readToolCheckoutRevision({
                toolFolder,
                runGitCommand
            })
            : null;
        return JSON.stringify([
            versions,
            revision,
            ts.version,
            typeScriptMorphManifest.version,
            parserManifest.version,
            process.version,
            process.platform,
            process.arch
        ]);
    }
    let identity: Promise<string> | null = null;
    return async function () {
        identity = identity ?? read();
        return identity;
    };
}
