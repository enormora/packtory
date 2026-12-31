import assert from 'node:assert';
import path from 'node:path';
import { suite, test } from 'mocha';
import { createGitCheckoutHeadReader, type GitCheckoutHeadReaderDependencies } from './git-checkout-head.ts';

type GitFile = 'directory' | 'executable' | 'readable';
type GitExecution = {
    readonly gitExecutable: string;
    readonly commandArguments: readonly string[];
};
type Checkout = Pick<GitCheckoutHeadReaderDependencies, 'executableSearchPath' | 'platform'> & {
    readonly files: Readonly<Record<string, GitFile>>;
    readonly gitError: Error | null;
    readonly gitOutput: string;
};

const linuxCheckout: Checkout = {
    executableSearchPath: '/git-bin',
    files: { '/git-bin/git': 'executable' },
    gitError: null,
    gitOutput: 'checked-out-head\n',
    platform: 'linux'
};
const windowsCheckout: Checkout = {
    ...linuxCheckout,
    files: { '/git-bin/git.exe': 'readable' },
    platform: 'win32'
};

function createFileManager(files: Checkout['files']): GitCheckoutHeadReaderDependencies['fileManager'] {
    return {
        async checkDirectory(filePath) {
            const file = files[filePath];
            return file === undefined ? { exists: false } : { exists: true, isDirectory: file === 'directory' };
        },
        async checkReadability(filePath) {
            return { isReadable: files[filePath] !== 'executable' };
        },
        async isExecutable(filePath) {
            return files[filePath] !== 'readable';
        }
    };
}

async function readCheckoutHead(
    checkout: Checkout
): Promise<{ readonly head: string | undefined; readonly executions: readonly GitExecution[]; }> {
    const executions: GitExecution[] = [];
    const readHead = createGitCheckoutHeadReader({
        fileManager: createFileManager(checkout.files),
        async readGitOutput(gitExecutable, commandArguments) {
            executions.push({ gitExecutable, commandArguments });
            if (checkout.gitError !== null) {
                throw checkout.gitError;
            }
            return checkout.gitOutput;
        },
        repositoryFolder: '/repository',
        platform: checkout.platform,
        executableSearchPath: checkout.executableSearchPath
    });
    return { head: await readHead(), executions };
}

suite('git-checkout-head', function () {
    test('reads the trimmed head of the repository', async function () {
        const { head } = await readCheckoutHead(linuxCheckout);

        assert.strictEqual(head, 'checked-out-head');
    });

    test('verifies HEAD inside the repository', async function () {
        const { executions } = await readCheckoutHead(linuxCheckout);

        assert.deepStrictEqual(executions, [
            {
                gitExecutable: '/git-bin/git',
                commandArguments: [ '-C', '/repository', 'rev-parse', '--verify', 'HEAD' ]
            }
        ]);
    });

    test('returns undefined when git fails', async function () {
        const { head } = await readCheckoutHead({ ...linuxCheckout, gitError: new Error('git failed') });

        assert.strictEqual(head, undefined);
    });

    test('returns undefined when git writes only whitespace', async function () {
        const { head } = await readCheckoutHead({ ...linuxCheckout, gitOutput: '\n' });

        assert.strictEqual(head, undefined);
    });

    test('uses the first executable git on the search path', async function () {
        const { executions } = await readCheckoutHead({
            ...linuxCheckout,
            executableSearchPath: [ '/missing', '/folder', '/readable', '/first', '/second' ].join(path.delimiter),
            files: {
                '/folder/git': 'directory',
                '/readable/git': 'readable',
                '/first/git': 'executable',
                '/second/git': 'executable'
            }
        });

        assert.deepStrictEqual(
            executions.map(function (execution) {
                return execution.gitExecutable;
            }),
            [ '/first/git' ]
        );
    });

    test('ignores git in relative search path folders', async function () {
        const { executions } = await readCheckoutHead({
            ...linuxCheckout,
            executableSearchPath: 'relative',
            files: { 'relative/git': 'executable' }
        });

        assert.deepStrictEqual(executions, []);
    });

    test('returns undefined when git is not on the search path', async function () {
        const { head } = await readCheckoutHead({ ...linuxCheckout, files: {} });

        assert.strictEqual(head, undefined);
    });

    test('runs a readable git.exe on Windows', async function () {
        const { executions } = await readCheckoutHead(windowsCheckout);

        assert.deepStrictEqual(
            executions.map(function (execution) {
                return execution.gitExecutable;
            }),
            [ '/git-bin/git.exe' ]
        );
    });

    test('ignores an unreadable git.exe on Windows', async function () {
        const { executions } = await readCheckoutHead({
            ...windowsCheckout,
            files: { '/git-bin/git.exe': 'executable' }
        });

        assert.deepStrictEqual(executions, []);
    });
});
