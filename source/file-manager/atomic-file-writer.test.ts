import assert from 'node:assert';
import { suite, test } from 'mocha';
import type { FileManager } from './file-manager.ts';
import { createAtomicFileWriter } from './atomic-file-writer.ts';

const destination = '/cache/result.json';
const temporary = '/cache/result.pending';

function writerFor(
    files: Readonly<Pick<Map<string, string>, 'delete' | 'get' | 'set'>>,
    failure: 'none' | 'replace' | 'write'
): FileManager['writeFile'] {
    return createAtomicFileWriter({
        temporaryPathFor() {
            return temporary;
        },
        async writeFile(filePath, data) {
            files.set(filePath, data);
            if (failure === 'write') {
                throw new Error('incomplete write');
            }
        },
        async replaceFile(source, target) {
            if (failure === 'replace') {
                throw new Error('replace unavailable');
            }
            files.set(target, files.get(source) ?? 'missing temporary file');
            files.delete(source);
        },
        async removeFile(filePath) {
            files.delete(filePath);
        }
    });
}

suite('atomic file writer', function () {
    test('replaces the destination with the completed file', async function () {
        const files = new Map([ [ destination, 'old value' ] ]);
        const write = writerFor(files, 'none');
        await write(destination, 'new value');

        assert.deepStrictEqual(files, new Map([ [ destination, 'new value' ] ]));
    });

    test('keeps the previous contents visible during a concurrent read', async function () {
        const files = new Map([ [ destination, 'old value' ] ]);
        const started = Promise.withResolvers<undefined>();
        const finish = Promise.withResolvers<undefined>();
        const delayedWriter = createAtomicFileWriter({
            temporaryPathFor() {
                return temporary;
            },
            async writeFile(filePath, data) {
                files.set(filePath, data.slice(0, 3));
                started.resolve(undefined);
                await finish.promise;
                files.set(filePath, data);
            },
            async replaceFile(source, target) {
                files.set(target, files.get(source) ?? 'missing temporary file');
                files.delete(source);
            },
            async removeFile(filePath) {
                files.delete(filePath);
            }
        });
        const pending = delayedWriter(destination, 'new value');
        try {
            await Promise.race([
                started.promise,
                (async function () {
                    await pending;
                    throw new Error('Atomic write completed before the temporary write started');
                })()
            ]);
            assert.strictEqual(files.get(destination), 'old value');
        } finally {
            finish.resolve(undefined);
            await pending;
        }
    });

    for (const failure of [ 'write', 'replace' ] as const) {
        test(`keeps the previous file and cleans up after failed ${failure}`, async function () {
            const files = new Map([ [ destination, 'old value' ] ]);
            const write = writerFor(files, failure);
            const [ result ] = await Promise.allSettled([ write(destination, 'new value') ]);

            assert.deepStrictEqual(
                { result: result.status, files },
                { result: 'rejected', files: new Map([ [ destination, 'old value' ] ]) }
            );
        });
    }
});
