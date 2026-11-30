import assert from 'node:assert';
import path from 'node:path';
import { suite, test } from 'mocha';
import { createInMemoryFileSystemHost } from '../test-libraries/delegating-file-system-host.ts';
import { createFakeFileManager } from '../test-libraries/fake-file-manager.ts';
import { assertDefined } from '../test-libraries/deep-subset-assertion.ts';
import {
    withInMemoryCompilerWorkspace,
    type InMemoryCompilerWorkspace
} from '../test-libraries/in-memory-compiler-workspace.ts';
import {
    compilerInputsAreCurrent,
    compilerInputsSchema,
    observeCompilerInputs,
    type CompilerInputObservation,
    type CompilerInputs
} from './compiler-inputs.ts';

const synchronousReads = [
    'readFileSync',
    'fileExistsSync',
    'directoryExistsSync',
    'readDirSync',
    'realpathSync'
] as const;

function readCompilerInput(
    observation: CompilerInputObservation,
    method: (typeof synchronousReads)[number],
    filePath: string
): void {
    observation.fileSystemHost[method](filePath);
}

function observeDirectory(workspace: InMemoryCompilerWorkspace, folder: string): CompilerInputs {
    const observed = observeCompilerInputs(workspace.fileSystemHost);
    readCompilerInput(observed, 'readDirSync', folder);
    const snapshot = observed.snapshot() ?? undefined;
    assertDefined(snapshot);
    assert.strictEqual(compilerInputsSchema.safeParse(snapshot).success, true);
    return snapshot;
}
type SourceObservation = {
    readonly file: string;
    readonly observed: CompilerInputObservation;
};
async function observeSource(workspace: InMemoryCompilerWorkspace): Promise<SourceObservation> {
    const file = await workspace.write('source.js', 'first');
    const observed = observeCompilerInputs(workspace.fileSystemHost);
    readCompilerInput(observed, 'readFileSync', file);
    return {
        file,
        observed
    };
}

suite('compiler input freshness', function () {
    suite('filesystem failures and writes', function () {
        test('rejects previously readable inputs after a filesystem failure', async function () {
            await withInMemoryCompilerWorkspace(async function (workspace) {
                const {
                    observed
                } = await observeSource(workspace);
                const snapshot = observed.snapshot() ?? undefined;
                assertDefined(snapshot);
                assert.strictEqual(
                    await compilerInputsAreCurrent({
                        ...workspace.fileManager,
                        async readFile() {
                            throw new Error('Filesystem unavailable');
                        }
                    }, snapshot),
                    false
                );
            });
        });

        test('forwards writes without recording them as compiler reads', async function () {
            await withInMemoryCompilerWorkspace(async function (workspace) {
                const file = path.join(workspace.folder, 'written.js');
                const observed = observeCompilerInputs(workspace.fileSystemHost);
                await observed.fileSystemHost.writeFile(file, 'export const value = 1;');
                assert.strictEqual(await workspace.fileManager.readFile(file), 'export const value = 1;');
                assert.deepStrictEqual(observed.snapshot(), []);
            });
        });
    });

    test('compares directory contents independently of enumeration order', async function () {
        await withInMemoryCompilerWorkspace(async function (workspace) {
            await Promise.all([ workspace.write('first.js', ''), workspace.write('second.js', '') ]);
            const snapshot = observeDirectory(workspace, workspace.folder);
            assert.strictEqual(
                await compilerInputsAreCurrent({
                    ...workspace.fileManager,
                    async listDirectoryEntries(folder) {
                        const entries = await workspace.fileManager.listDirectoryEntries(folder);
                        return entries.toReversed();
                    }
                }, snapshot),
                true
            );
        });
    });
    for (const method of synchronousReads) {
        test(`validates the observed ${method} result`, async function () {
            await withInMemoryCompilerWorkspace(async function (workspace) {
                const file = await workspace.write('source.js', 'export const value = 1;');
                const observed = observeCompilerInputs(workspace.fileSystemHost);
                readCompilerInput(observed, method, method.toLowerCase().includes('dir') ? workspace.folder : file);
                const snapshot = observed.snapshot() ?? undefined;
                assertDefined(snapshot);
                assert.strictEqual(snapshot.length, 1);
                assert.strictEqual(await compilerInputsAreCurrent(workspace.fileManager, snapshot), true);
            });
        });
    }

    test('invalidates changed file contents and negative file and directory lookups', async function () {
        await withInMemoryCompilerWorkspace(async function (workspace) {
            const {
                observed
            } = await observeSource(workspace);
            readCompilerInput(observed, 'fileExistsSync', path.join(workspace.folder, 'missing.js'));
            readCompilerInput(observed, 'directoryExistsSync', path.join(workspace.folder, 'missing'));
            await workspace.write('source.js', 'second');
            const snapshot = observed.snapshot() ?? undefined;
            assertDefined(snapshot);
            assert.strictEqual(await compilerInputsAreCurrent(workspace.fileManager, snapshot), false);
        });
    });

    test('rejects a snapshot when an input changes during analysis', async function () {
        await withInMemoryCompilerWorkspace(async function (workspace) {
            const {
                file,
                observed
            } = await observeSource(workspace);
            await workspace.write('source.js', 'second');
            readCompilerInput(observed, 'readFileSync', file);
            assert.strictEqual(observed.snapshot(), null);
        });
    });

    test('observes unreadable paths becoming readable', async function () {
        await withInMemoryCompilerWorkspace(async function (workspace) {
            const file = path.join(workspace.folder, 'missing.js');
            const observed = observeCompilerInputs(workspace.fileSystemHost);
            assert.throws(function () {
                readCompilerInput(observed, 'readFileSync', file);
            }, /not found/u);
            const snapshot = observed.snapshot() ?? undefined;
            assertDefined(snapshot);
            assert.strictEqual(await compilerInputsAreCurrent(workspace.fileManager, snapshot), true);
            await workspace.write('missing.js', 'available');
            assert.strictEqual(await compilerInputsAreCurrent(workspace.fileManager, snapshot), false);
        });
    });

    suite('unsupported observations', function () {
        for (const method of [ 'readFile', 'fileExists', 'directoryExists' ] as const) {
            test(`declines reuse for asynchronous ${method}`, async function () {
                await withInMemoryCompilerWorkspace(async function (workspace) {
                    const file = await workspace.write('source.js', 'first');
                    const observed = observeCompilerInputs(workspace.fileSystemHost);
                    const filePath = method === 'directoryExists' ? workspace.folder : file;
                    assert.deepStrictEqual(
                        await observed.fileSystemHost[method](filePath),
                        await workspace.fileSystemHost[method](filePath)
                    );
                    assert.strictEqual(observed.snapshot(), null);
                });
            });
        }
        for (const method of [ 'glob', 'globSync' ] as const) {
            test(`declines reuse for ${method} observations`, async function () {
                await withInMemoryCompilerWorkspace(async function (workspace) {
                    await workspace.write('source.js', 'first');
                    const observed = observeCompilerInputs(workspace.fileSystemHost);
                    assert.strictEqual(
                        observed.fileSystemHost.isCaseSensitive(),
                        workspace.fileSystemHost.isCaseSensitive()
                    );
                    assert.deepStrictEqual(observed.snapshot(), []);
                    await observed.fileSystemHost[method]([ `${workspace.folder}/*.js` ]);
                    assert.strictEqual(observed.snapshot(), null);
                });
            });
        }
    });

    suite('recorded observations', function () {
        test('records symlink target existence independently of its directory entry', function () {
            const host = createInMemoryFileSystemHost({
                readDirSync() {
                            return [ {
                                name: '/virtual/link.js',
                                isFile: true,
                                isDirectory: false,
                                isSymlink: true
                            } ];
                }
            });
            const observed = observeCompilerInputs(host);
            readCompilerInput(observed, 'readDirSync', '/virtual');
            assert.deepStrictEqual(observed.snapshot(), [ {
                operation: 'fileExists',
                filePath: '/virtual/link.js',
                value: 'true'
            }, {
                operation: 'readDir',
                filePath: '/virtual',
                value: JSON.stringify([ {
                    name: '/virtual/link.js',
                    isDirectory: false,
                    isSymlink: true
                } ])
            } ]);
        });
        for (
            const [ status, isDirectory ] of [
                [ {
                    exists: false
                }, false ],
                [ {
                    exists: true,
                    isDirectory: false
                }, false ],
                [ {
                    exists: true,
                    isDirectory: true
                }, true ]
            ] as const
        ) {
            test(`validates symlink directory targets: ${JSON.stringify(status)}`, async function () {
                const fileManager = createFakeFileManager({
                    simulatedListDirectoryResponses: [ {
                        value: [ {
                            name: 'link',
                            isDirectory: false,
                            isSymbolicLink: true
                        } ]
                    } ],
                    simulatedCheckDirectoryResponses: [ {
                        value: status
                    } ]
                });
                const current = await compilerInputsAreCurrent(fileManager, [ {
                    operation: 'readDir',
                    filePath: '/folder',
                    value: JSON.stringify([ {
                        name: '/folder/link',
                        isDirectory,
                        isSymlink: true
                    } ])
                } ]);
                assert.strictEqual(current, true);
                assert.deepStrictEqual(fileManager.getAllCheckDirectoryCalls(), [ {
                    fileOrFolderPath: '/folder/link'
                } ]);
            });
        }
    });
});
