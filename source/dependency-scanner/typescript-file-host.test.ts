import assert from 'node:assert';
import { suite, test, type AsyncFunc as AsynchronousTestFunction } from 'mocha';
import { type SinonSpy, fake } from 'sinon';
import { InMemoryFileSystemHost } from 'ts-morph';
import { createInMemoryFileSystemHost } from '../test-libraries/delegating-file-system-host.ts';
import {
    createFileSystemAdapters,
    type FileSystemAdapters
} from './typescript-file-host.ts';

type Overrides = {
    readonly fileExists?: SinonSpy;
    readonly fileExistsSync?: SinonSpy;
    readonly directoryExists?: SinonSpy;
    readonly directoryExistsSync?: SinonSpy;
    readonly readFile?: SinonSpy;
    readonly readFileSync?: SinonSpy;
};

function fileSystemAdaptersFactory(overrides: Overrides): FileSystemAdapters {
    const fileSystemHost = createInMemoryFileSystemHost({
        fileExists: fake.resolves(false),
        fileExistsSync: fake.returns(false),
        directoryExists: fake.resolves(false),
        directoryExistsSync: fake.returns(false),
        readFile: fake.resolves(''),
        readFileSync: fake.returns(''),
        ...overrides
    });
    return createFileSystemAdapters({ fileSystemHost });
}

type WrappedFileHostMethodCallTestCase = {
    readonly method: 'directoryExists' | 'directoryExistsSync' | 'fileExists' | 'fileExistsSync';
    readonly adapter: 'fileSystemHostFilteringDeclarationFiles' | 'fileSystemHostWithoutFilter';
    readonly pathToCheck: string;
    readonly upstreamMethodReturnValue: boolean;
    readonly expectedResult: boolean;
    readonly expectedUpstreamCalls: readonly unknown[];
};

function checkWrappedFileHostMethod(testCase: WrappedFileHostMethodCallTestCase): AsynchronousTestFunction {
    return async function () {
        const upstreamMethod = [ 'fileExists', 'directoryExists' ].includes(testCase.method)
            ? fake.resolves(testCase.upstreamMethodReturnValue)
            : fake.returns(testCase.upstreamMethodReturnValue);

        const fileSystemAdapters = fileSystemAdaptersFactory({ [testCase.method]: upstreamMethod });
        const adapter = fileSystemAdapters[testCase.adapter];

        const result = await adapter[testCase.method](testCase.pathToCheck);

        assert.strictEqual(result, testCase.expectedResult);
        assert.deepStrictEqual(upstreamMethod.args, testCase.expectedUpstreamCalls);
    };
}

suite('typescript-file-host', function () {
    suite('filtering', function () {
        suite('file existence', function () {
            test(
                'fileSystemHostFilteringDeclarationFiles.fileExists returns false when the file extension is .d.ts',
                checkWrappedFileHostMethod({
                    method: 'fileExists',
                    adapter: 'fileSystemHostFilteringDeclarationFiles',
                    pathToCheck: 'foo/bar.d.ts',
                    upstreamMethodReturnValue: true,
                    expectedResult: false,
                    expectedUpstreamCalls: []
                })
            );

            test(
                'fileSystemHostFilteringDeclarationFiles.fileExists returns false when the file extension is .d.cts',
                checkWrappedFileHostMethod({
                    method: 'fileExists',
                    adapter: 'fileSystemHostFilteringDeclarationFiles',
                    pathToCheck: 'foo/bar.d.cts',
                    upstreamMethodReturnValue: true,
                    expectedResult: false,
                    expectedUpstreamCalls: []
                })
            );

            test(
                'fileSystemHostFilteringDeclarationFiles.fileExists returns false when the file extension is .d.mts',
                checkWrappedFileHostMethod({
                    method: 'fileExists',
                    adapter: 'fileSystemHostFilteringDeclarationFiles',
                    pathToCheck: 'foo/bar.d.mts',
                    upstreamMethodReturnValue: true,
                    expectedResult: false,
                    expectedUpstreamCalls: []
                })
            );

            test(
                'fileSystemHostFilteringDeclarationFiles.fileExists treats declaration file extensions case-insensitively',
                checkWrappedFileHostMethod({
                    method: 'fileExists',
                    adapter: 'fileSystemHostFilteringDeclarationFiles',
                    pathToCheck: 'foo/BAR.D.TS',
                    upstreamMethodReturnValue: true,
                    expectedResult: false,
                    expectedUpstreamCalls: []
                })
            );

            test(
                'fileSystemHostFilteringDeclarationFiles.fileExists returns the same value from the wrapped fileSystemHost when it is not a declaration file',
                checkWrappedFileHostMethod({
                    method: 'fileExists',
                    adapter: 'fileSystemHostFilteringDeclarationFiles',
                    pathToCheck: 'foo/bar.txt',
                    upstreamMethodReturnValue: true,
                    expectedResult: true,
                    expectedUpstreamCalls: [ [ 'foo/bar.txt' ] ]
                })
            );

            test(
                'fileSystemHostFilteringDeclarationFiles.fileExistsSync returns false when the file extension is .d.ts',
                checkWrappedFileHostMethod({
                    method: 'fileExistsSync',
                    adapter: 'fileSystemHostFilteringDeclarationFiles',
                    pathToCheck: 'foo/bar.d.ts',
                    upstreamMethodReturnValue: true,
                    expectedResult: false,
                    expectedUpstreamCalls: []
                })
            );

            test(
                'fileSystemHostFilteringDeclarationFiles.fileExistsSync returns false when the file extension is .d.cts',
                checkWrappedFileHostMethod({
                    method: 'fileExistsSync',
                    adapter: 'fileSystemHostFilteringDeclarationFiles',
                    pathToCheck: 'foo/bar.d.cts',
                    upstreamMethodReturnValue: true,
                    expectedResult: false,
                    expectedUpstreamCalls: []
                })
            );

            test(
                'fileSystemHostFilteringDeclarationFiles.fileExistsSync returns false when the file extension is .d.mts',
                checkWrappedFileHostMethod({
                    method: 'fileExistsSync',
                    adapter: 'fileSystemHostFilteringDeclarationFiles',
                    pathToCheck: 'foo/bar.d.mts',
                    upstreamMethodReturnValue: true,
                    expectedResult: false,
                    expectedUpstreamCalls: []
                })
            );

            test(
                'fileSystemHostFilteringDeclarationFiles.fileExistsSync treats declaration file extensions case-insensitively',
                checkWrappedFileHostMethod({
                    method: 'fileExistsSync',
                    adapter: 'fileSystemHostFilteringDeclarationFiles',
                    pathToCheck: 'foo/BAR.D.MTS',
                    upstreamMethodReturnValue: true,
                    expectedResult: false,
                    expectedUpstreamCalls: []
                })
            );

            test(
                'fileSystemHostFilteringDeclarationFiles.fileExistsSync returns the same value from the wrapped fileSystemHost when it is not a declaration file',
                checkWrappedFileHostMethod({
                    method: 'fileExistsSync',
                    adapter: 'fileSystemHostFilteringDeclarationFiles',
                    pathToCheck: 'foo/bar.txt',
                    upstreamMethodReturnValue: true,
                    expectedResult: true,
                    expectedUpstreamCalls: [ [ 'foo/bar.txt' ] ]
                })
            );
        });

        suite('directory existence', function () {
            test(
                'fileSystemHostFilteringDeclarationFiles.directoryExists returns false when the path contains the segments node_modules/@types/',
                checkWrappedFileHostMethod({
                    method: 'directoryExists',
                    adapter: 'fileSystemHostFilteringDeclarationFiles',
                    pathToCheck: 'foo/node_modules/@types/bar',
                    upstreamMethodReturnValue: true,
                    expectedResult: false,
                    expectedUpstreamCalls: []
                })
            );

            test(
                'fileSystemHostFilteringDeclarationFiles.directoryExists returns the same value from the wrapped fileSystemHost when it doesn’t contain a type-roots path segment',
                checkWrappedFileHostMethod({
                    method: 'directoryExists',
                    adapter: 'fileSystemHostFilteringDeclarationFiles',
                    pathToCheck: 'foo/node_modules/bar',
                    upstreamMethodReturnValue: true,
                    expectedResult: true,
                    expectedUpstreamCalls: [ [ 'foo/node_modules/bar' ] ]
                })
            );

            test(
                'fileSystemHostFilteringDeclarationFiles.directoryExistsSync returns false when the path contains the segments node_modules/@types',
                checkWrappedFileHostMethod({
                    method: 'directoryExistsSync',
                    adapter: 'fileSystemHostFilteringDeclarationFiles',
                    pathToCheck: 'foo/node_modules/@types/bar',
                    upstreamMethodReturnValue: true,
                    expectedResult: false,
                    expectedUpstreamCalls: []
                })
            );

            test(
                'fileSystemHostFilteringDeclarationFiles.directoryExistsSync returns the same value from the wrapped fileSystemHost when it doesn’t contain a type-roots path segment',
                checkWrappedFileHostMethod({
                    method: 'directoryExistsSync',
                    adapter: 'fileSystemHostFilteringDeclarationFiles',
                    pathToCheck: 'foo/node_modules/bar',
                    upstreamMethodReturnValue: true,
                    expectedResult: true,
                    expectedUpstreamCalls: [ [ 'foo/node_modules/bar' ] ]
                })
            );
        });

        suite('unfiltered file existence', function () {
            test(
                'fileSystemHostWithoutFilter.fileExists returns the same value from the wrapped fileSystemHost even when a declaration file is given',
                checkWrappedFileHostMethod({
                    method: 'fileExists',
                    adapter: 'fileSystemHostWithoutFilter',
                    pathToCheck: 'foo/bar.d.ts',
                    upstreamMethodReturnValue: true,
                    expectedResult: true,
                    expectedUpstreamCalls: [ [ 'foo/bar.d.ts' ] ]
                })
            );

            test(
                'fileSystemHostWithoutFilter.fileExistsSync returns the same value from the wrapped fileSystemHost even when a declaration file is given',
                checkWrappedFileHostMethod({
                    method: 'fileExistsSync',
                    adapter: 'fileSystemHostWithoutFilter',
                    pathToCheck: 'foo/bar.d.ts',
                    upstreamMethodReturnValue: true,
                    expectedResult: true,
                    expectedUpstreamCalls: [ [ 'foo/bar.d.ts' ] ]
                })
            );
        });
    });

    suite('unfiltered host', function () {
        test(
            'fileSystemHostWithoutFilter.directoryExists returns the same value from the wrapped fileSystemHost even when a type-roots path is given',
            checkWrappedFileHostMethod({
                method: 'directoryExists',
                adapter: 'fileSystemHostWithoutFilter',
                pathToCheck: 'foo/node_modules/@types/bar',
                upstreamMethodReturnValue: true,
                expectedResult: true,
                expectedUpstreamCalls: [ [ 'foo/node_modules/@types/bar' ] ]
            })
        );

        test(
            'fileSystemHostWithoutFilter.directoryExistsSync returns the same value from the wrapped fileSystemHost even when a type-roots path is given',
            checkWrappedFileHostMethod({
                method: 'directoryExistsSync',
                adapter: 'fileSystemHostWithoutFilter',
                pathToCheck: 'foo/node_modules/@types/bar',
                upstreamMethodReturnValue: true,
                expectedResult: true,
                expectedUpstreamCalls: [ [ 'foo/node_modules/@types/bar' ] ]
            })
        );
    });

    suite('type roots filtering', function () {
        test(
            'fileSystemHostFilteringDeclarationFiles.directoryExists returns false when the path ends with the segments node_modules/@types',
            checkWrappedFileHostMethod({
                method: 'directoryExists',
                adapter: 'fileSystemHostFilteringDeclarationFiles',
                pathToCheck: 'foo/node_modules/@types',
                upstreamMethodReturnValue: true,
                expectedResult: false,
                expectedUpstreamCalls: []
            })
        );

        test(
            'fileSystemHostFilteringDeclarationFiles.directoryExists returns the same value from the wrapped fileSystemHost when the path contains node_modules/@types which is not the end of the segment',
            checkWrappedFileHostMethod({
                method: 'directoryExists',
                adapter: 'fileSystemHostFilteringDeclarationFiles',

                pathToCheck: 'foo/node_modules/@typesomething/foo',
                upstreamMethodReturnValue: true,
                expectedResult: true,

                expectedUpstreamCalls: [ [ 'foo/node_modules/@typesomething/foo' ] ]
            })
        );

        test(
            'fileSystemHostFilteringDeclarationFiles.directoryExistsSync returns false when the path ends with the segments node_modules/@types',
            checkWrappedFileHostMethod({
                method: 'directoryExistsSync',
                adapter: 'fileSystemHostFilteringDeclarationFiles',
                pathToCheck: 'foo/node_modules/@types',
                upstreamMethodReturnValue: true,
                expectedResult: false,
                expectedUpstreamCalls: []
            })
        );

        test(
            'fileSystemHostFilteringDeclarationFiles.directoryExistsSync returns the same value from the wrapped fileSystemHost when the path contains node_modules/@types which is not the end of the segment',
            checkWrappedFileHostMethod({
                method: 'directoryExistsSync',
                adapter: 'fileSystemHostFilteringDeclarationFiles',

                pathToCheck: 'foo/node_modules/@typesomething/foo',
                upstreamMethodReturnValue: true,
                expectedResult: true,

                expectedUpstreamCalls: [ [ 'foo/node_modules/@typesomething/foo' ] ]
            })
        );
    });

    suite('inherited methods', function () {
        test('keeps the methods that the wrapped host inherits when filtering declaration files', function () {
            const { fileSystemHostFilteringDeclarationFiles } = createFileSystemAdapters({
                fileSystemHost: new InMemoryFileSystemHost()
            });

            assert.strictEqual(fileSystemHostFilteringDeclarationFiles.getCurrentDirectory(), '/');
        });
    });

    suite('virtual package json', function () {
        test('withVirtualPackageManifest() makes the configured package.json path exist even when the wrapped host says it does not', async function () {
            const fileSystemAdapters = fileSystemAdaptersFactory({
                fileExists: fake.resolves(false),
                fileExistsSync: fake.returns(false)
            });
            const virtualHost = fileSystemAdapters.withVirtualPackageManifest(
                fileSystemAdapters.fileSystemHostWithoutFilter,
                '/repo/source',
                { type: 'module', imports: { '#foo': './foo.js' } }
            );

            assert.strictEqual(await virtualHost.fileExists('/repo/source/package.json'), true);
            // eslint-disable-next-line node/no-sync -- ts-morph hosts require sync methods
            assert.strictEqual(virtualHost.fileExistsSync('/repo/source/package.json'), true);
        });

        test('withVirtualPackageManifest() delegates existence checks for non-package.json paths to the wrapped host', async function () {
            const fileExists = fake.resolves(false);
            const fileExistsSync = fake.returns(true);
            const fileSystemAdapters = fileSystemAdaptersFactory({ fileExists, fileExistsSync });
            const virtualHost = fileSystemAdapters.withVirtualPackageManifest(
                fileSystemAdapters.fileSystemHostWithoutFilter,
                '/repo/source',
                { type: 'module' }
            );

            assert.strictEqual(await virtualHost.fileExists('/repo/source/foo.js'), false);
            // eslint-disable-next-line node/no-sync -- ts-morph hosts require sync methods
            assert.strictEqual(virtualHost.fileExistsSync('/repo/source/foo.js'), true);
            assert.deepStrictEqual(fileExists.args, [ [ '/repo/source/foo.js' ] ]);
            assert.deepStrictEqual(fileExistsSync.args, [ [ '/repo/source/foo.js' ] ]);
        });

        test('withVirtualPackageManifest() returns the serialized mainPackageManifest for reads of the virtual manifest', async function () {
            const readFile = fake.resolves('from-disk');
            const readFileSync = fake.returns('from-disk-sync');
            const fileSystemAdapters = fileSystemAdaptersFactory({ readFile, readFileSync });
            const mainPackageManifest = { type: 'module' as const, imports: { '#foo': './foo.js' } };
            const virtualHost = fileSystemAdapters.withVirtualPackageManifest(
                fileSystemAdapters.fileSystemHostWithoutFilter,
                '/repo/source',
                mainPackageManifest
            );

            assert.strictEqual(
                await virtualHost.readFile('/repo/source/package.json'),
                JSON.stringify(mainPackageManifest, null, 2)
            );

            assert.strictEqual(
                // eslint-disable-next-line node/no-sync -- exercising the sync branch of the virtual host under test
                virtualHost.readFileSync('/repo/source/package.json'),
                JSON.stringify(mainPackageManifest, null, 2)
            );
            assert.strictEqual(readFile.callCount, 0);
            assert.strictEqual(readFileSync.callCount, 0);
        });

        test('withVirtualPackageManifest() delegates reads for non-package.json paths to the wrapped host', async function () {
            const readFile = fake.resolves('from-disk');
            const readFileSync = fake.returns('from-disk-sync');
            const fileSystemAdapters = fileSystemAdaptersFactory({ readFile, readFileSync });
            const virtualHost = fileSystemAdapters.withVirtualPackageManifest(
                fileSystemAdapters.fileSystemHostWithoutFilter,
                '/repo/source',
                { type: 'module' }
            );

            assert.strictEqual(await virtualHost.readFile('/repo/source/foo.js'), 'from-disk');
            // eslint-disable-next-line node/no-sync -- ts-morph hosts require sync methods
            assert.strictEqual(virtualHost.readFileSync('/repo/source/foo.js'), 'from-disk-sync');
            assert.deepStrictEqual(readFile.args, [ [ '/repo/source/foo.js', undefined ] ]);
            assert.deepStrictEqual(readFileSync.args, [ [ '/repo/source/foo.js' ] ]);
        });
    });
});
