import assert from 'node:assert';
import { suite, test } from 'mocha';
import { readToolCheckoutRevision } from './tool-checkout-revision.ts';

const checkout = '/tool/source/packtory';
const revision = '623bef38d9e3b67aba2d737ecc32678929a58189';

async function resolveCheckout(standardOutput: string): Promise<string> {
    return readToolCheckoutRevision({
        toolFolder: checkout,
        async runGitCommand() {
            return { standardOutput, standardError: '' };
        }
    });
}

suite('tool checkout revision', function () {
    test('reads the commit recorded in a clean checkout', async function () {
        const result = await resolveCheckout(`# branch.head (detached)\n# branch.oid ${revision}\n`);

        assert.strictEqual(result, revision);
    });

    test('accepts a SHA-256 tool checkout revision', async function () {
        const digest = '0123456789abcdef'.repeat(4);
        const result = await resolveCheckout(`# branch.oid ${digest}\n`);

        assert.strictEqual(result, digest);
    });

    test('checks source paths relative to the tool checkout', async function () {
        const commands: (readonly string[])[] = [];
        await readToolCheckoutRevision({
            toolFolder: checkout,
            async runGitCommand(command, args) {
                commands.push([ command, ...args ]);
                return { standardOutput: `# branch.oid ${revision}\n`, standardError: '' };
            }
        });

        assert.deepStrictEqual(commands, [ [
            'git',
            '-C',
            checkout,
            'status',
            '--porcelain=v2',
            '--branch',
            '--untracked-files=all',
            '--',
            ':(top)source',
            ':(top)package.json',
            ':(top)package-lock.json',
            ':(top)patches'
        ] ]);
    });

    for (const status of [
        { description: 'unresolved revision', output: '# branch.head (detached)\n' },
        { description: 'unborn branch', output: '# branch.oid (initial)\n' },
        { description: 'malformed revisions', output: '# branch.oid invalid\n' },
        { description: 'a prefixed revision', output: `# branch.oid prefix-${revision}\n` },
        { description: 'a suffixed revision', output: `# branch.oid ${revision}-suffix\n` },
        { description: 'tracked changes', output: `# branch.oid ${revision}\n1 .M N... file\n` },
        { description: 'untracked sources', output: `# branch.oid ${revision}\n? source/parser.ts\n` }
    ]) {
        test(`rejects ${status.description}`, async function () {
            await assert.rejects(resolveCheckout(status.output), /requires a clean tool checkout/u);
        });
    }
});
