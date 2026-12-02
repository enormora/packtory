import assert from 'node:assert';
import zlib from 'node:zlib';
import { suite, test } from 'mocha';
import sinon from 'sinon';
import { withPromiseDeadline } from '../test-libraries/promise-with-deadline.ts';
import { extractTarEntries } from './extract-tar.ts';
import { createTarballBuilder } from './tarball-builder.ts';

suite('tarball-builder', function () {
    test('creates an empty tarball', async function () {
        const builder = createTarballBuilder();
        const tarballBuffer = await builder.build([]);
        const entries = await withPromiseDeadline(extractTarEntries(tarballBuffer), 'empty tarball builder extraction');

        assert.deepStrictEqual(entries, []);
    });

    test('creates a tarball with one file', async function () {
        const builder = createTarballBuilder();

        const tarballBuffer = await builder.build([ { filePath: 'foo.txt', content: 'bar', isExecutable: false } ]);
        const entries = await withPromiseDeadline(
            extractTarEntries(tarballBuffer),
            'single-file tarball builder extraction'
        );

        assert.deepStrictEqual(entries, [
            {
                header: {
                    devmajor: 0,
                    devminor: 0,
                    gid: 0,
                    gname: '',
                    linkname: null,
                    mode: 420,
                    mtime: new Date(0),
                    name: 'foo.txt',
                    pax: null,
                    size: 3,
                    type: 'file',
                    uid: 0,
                    uname: ''
                },
                content: 'bar'
            }
        ]);
    });

    test('sets the file mode in the tar header correctly when the file is executable', async function () {
        const builder = createTarballBuilder();

        const tarballBuffer = await builder.build([ { filePath: 'foo.txt', content: 'bar', isExecutable: true } ]);
        const entries = await withPromiseDeadline(
            extractTarEntries(tarballBuffer),
            'executable tarball builder extraction'
        );

        assert.deepStrictEqual(entries, [
            {
                header: {
                    devmajor: 0,
                    devminor: 0,
                    gid: 0,
                    gname: '',
                    linkname: null,
                    mode: 493,
                    mtime: new Date(0),
                    name: 'foo.txt',
                    pax: null,
                    size: 3,
                    type: 'file',
                    uid: 0,
                    uname: ''
                },
                content: 'bar'
            }
        ]);
    });

    test('creates a tarball with many nested files', async function () {
        const builder = createTarballBuilder();

        const tarballBuffer = await builder.build([
            { filePath: '1.txt', content: '1', isExecutable: false },
            { filePath: 'foo/2.txt', content: '2', isExecutable: false },
            { filePath: 'foo/bar/3.txt', content: '3', isExecutable: false },
            { filePath: 'foo/bar/baz/4.txt', content: '4', isExecutable: false }
        ]);
        const entries = await withPromiseDeadline(
            extractTarEntries(tarballBuffer),
            'nested tarball builder extraction'
        );
        const expectedBaseHeaders = {
            devmajor: 0,
            devminor: 0,
            gid: 0,
            gname: '',
            linkname: null,
            mode: 420,
            mtime: new Date(0),
            pax: null,
            uid: 0,
            uname: '',
            type: 'file'
        } as const;

        assert.deepStrictEqual(entries, [
            {
                header: {
                    ...expectedBaseHeaders,
                    name: '1.txt',
                    size: 1
                },
                content: '1'
            },
            {
                header: {
                    ...expectedBaseHeaders,
                    name: 'foo/2.txt',
                    size: 1
                },
                content: '2'
            },
            {
                header: {
                    ...expectedBaseHeaders,
                    name: 'foo/bar/3.txt',
                    size: 1
                },
                content: '3'
            },
            {
                header: {
                    ...expectedBaseHeaders,
                    name: 'foo/bar/baz/4.txt',
                    size: 1
                },
                content: '4'
            }
        ]);
    });

    test('creates gzip streams with the maximum compression level', async function () {
        const createGzip = sinon.spy(function (options?: Readonly<zlib.ZlibOptions>) {
            return zlib.createGzip(options);
        });
        const builder = createTarballBuilder(createGzip);
        await builder.build([ { filePath: 'foo.txt', content: 'bar', isExecutable: false } ]);

        assert.deepStrictEqual(createGzip.firstCall.args, [ { level: 9 } ]);
    });

    test('includes raw bytes alongside inline file descriptions', async function () {
        const builder = createTarballBuilder();
        const tarballBuffer = await builder.build([
            { filePath: 'index.js', content: 'console.log(0);', isExecutable: false },
            {
                filePath: 'node_modules/package/main.js',
                content: Buffer.from('vendored-bytes', 'utf8'),
                isExecutable: false
            }
        ]);
        const entries = await withPromiseDeadline(extractTarEntries(tarballBuffer), 'binary tar extraction');

        assert.deepStrictEqual(
            entries.map(function (entry) {
                return { name: entry.header.name, content: entry.content };
            }),
            [
                { name: 'index.js', content: 'console.log(0);' },
                { name: 'node_modules/package/main.js', content: 'vendored-bytes' }
            ]
        );
    });

    test('uses executable mode for binary archive files', async function () {
        const builder = createTarballBuilder();
        const tarballBuffer = await builder.build([ {
            filePath: 'node_modules/package/bin/run.sh',
            content: Buffer.from('#!/bin/sh', 'utf8'),
            isExecutable: true
        } ]);
        const [ entry ] = await withPromiseDeadline(extractTarEntries(tarballBuffer), 'executable tar extraction');

        assert.strictEqual(entry?.header.mode, 493);
    });
});
