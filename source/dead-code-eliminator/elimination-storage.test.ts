import assert from 'node:assert';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { suite, test } from 'mocha';
import { createAtomicFileWriter } from '../file-manager/atomic-file-writer.ts';
import type { FileManager } from '../file-manager/file-manager.ts';
import { withInMemoryCompilerWorkspace } from '../test-libraries/in-memory-compiler-workspace.ts';
import { createEliminationStorage } from './elimination-storage.ts';

const slot = 'node_modules/.cache/packtory/elimination-delta-v1.json';

async function readDuringReplacement(folder: string, fileManager: FileManager): Promise<unknown> {
    const staged = Promise.withResolvers<undefined>();
    const continueWrite = Promise.withResolvers<undefined>();
    const writeFile = createAtomicFileWriter({
        ...fileManager,
        temporaryPathFor(destination) {
            return `${destination}.pending`;
        },
        async replaceFile(source, target) {
            staged.resolve(undefined);
            await continueWrite.promise;
            await fileManager.writeFile(target, await fileManager.readFile(source));
            await fileManager.removeFile(source);
        }
    });
    const replacement = createEliminationStorage(folder, { ...fileManager, writeFile });
    const pending = replacement.write({ identity: 'next-work' });
    try {
        await Promise.race([
            staged.promise,
            (async function () {
                await pending;
                throw new Error('Cache write completed before atomic replacement started');
            })()
        ]);
        return await replacement.read();
    } finally {
        continueWrite.resolve(undefined);
        await pending;
    }
}

suite('elimination storage', function () {
    test('reopens the completed versioned slot', async function () {
        await withInMemoryCompilerWorkspace(async function ({ folder, fileManager }) {
            const snapshot = { identity: 'linked-package', compilerInputs: [] };
            await createEliminationStorage(folder, fileManager).write(snapshot);

            assert.deepStrictEqual(await createEliminationStorage(folder, fileManager).read(), snapshot);
        });
    });

    test('keeps the snapshot in the workspace versioned file', async function () {
        await withInMemoryCompilerWorkspace(async function (workspace) {
            const { fileManager, folder } = workspace;
            await createEliminationStorage(folder, fileManager).write({ identity: 'linked-package' });

            assert.match(await fileManager.readFile(path.join(folder, slot)), /linked-package/u);
        });
    });

    test('reports a failed write without throwing', async function () {
        await withInMemoryCompilerWorkspace(async function ({ folder, fileManager }) {
            const storage = createEliminationStorage(folder, {
                readFile: fileManager.readFile,
                async writeFile() {
                    throw new Error('cache folder unavailable');
                }
            });

            assert.strictEqual(await storage.write({ identity: 'package' }), false);
        });
    });

    test('reports a completed write', async function () {
        await withInMemoryCompilerWorkspace(async function ({ folder, fileManager }) {
            assert.strictEqual(
                await createEliminationStorage(folder, fileManager).write({ identity: 'package' }),
                true
            );
        });
    });

    const incompleteContent = '{"identity":';
    for (const { description, encoded } of [
        { description: 'malformed envelope', encoded: '{"content":' },
        { description: 'unrecognized envelope', encoded: '{"identity":"package"}' },
        { description: 'corrupt content', encoded: '{"content":"{}","digest":"wrong"}' },
        {
            description: 'malformed checksummed content',
            encoded: JSON.stringify({
                content: incompleteContent,
                digest: createHash('sha256').update(incompleteContent).digest('hex')
            })
        }
    ]) {
        test(`discards ${description}`, async function () {
            await withInMemoryCompilerWorkspace(async function ({ folder, fileManager }) {
                await fileManager.writeFile(path.join(folder, slot), encoded);

                assert.strictEqual(await createEliminationStorage(folder, fileManager).read(), null);
            });
        });
    }

    test('reads the preceding snapshot while an atomic replacement is pending', async function () {
        await withInMemoryCompilerWorkspace(async function (workspace) {
            const oldSnapshot = { identity: 'previous-work' };
            const { folder, fileManager } = workspace;
            await createEliminationStorage(folder, fileManager).write(oldSnapshot);

            assert.deepStrictEqual(await readDuringReplacement(folder, fileManager), oldSnapshot);
        });
    });
});
