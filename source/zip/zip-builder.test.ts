import assert from 'node:assert';
import { suite, test } from 'mocha';
import sinon from 'sinon';
import { zip as fflateZip, type FlateCallback } from 'fflate';
import { extractZipEntries } from '../test-libraries/extract-zip.ts';
import { withPromiseDeadline } from '../test-libraries/promise-with-deadline.ts';
import { createZipBuilder, type ZipBuilder } from './zip-builder.ts';

type ZipEntryOptions = {
    readonly os: number;
    readonly attrs: number;
    readonly mtime: number;
    readonly level: typeof maximumCompressionLevel;
};

type ZippableFileMap = Readonly<Record<string, [Uint8Array, ZipEntryOptions]>>;
type ZipFileDescriptions = Parameters<ZipBuilder['build']>[0];

const nonExecutableUnixMode = 0o10_0644;
const executableUnixMode = 0o10_0755;
const unixOperatingSystem = 3;
const staticFileModificationTimestamp = 315_576_000_000;
const maximumCompressionLevel = 9;
const highBytesScale = 65_536;
const zipBuildDeadlineMilliseconds = 50;

function runFflateZip(data: ZippableFileMap, options: Readonly<Record<string, never>>, callback: FlateCallback): void {
    fflateZip(data, options, callback);
}

function encodeText(content: string): Uint8Array {
    const encoder = new TextEncoder();
    return encoder.encode(content);
}

async function buildZipWithDeadline(
    builder: ZipBuilder,
    fileDescriptions: ZipFileDescriptions
): Promise<Buffer> {
    return await withPromiseDeadline(
        builder.build(fileDescriptions),
        'zip builder completion',
        zipBuildDeadlineMilliseconds
    );
}

suite('zip-builder', function () {
    suite('file entries', function () {
        test('creates an empty zip', async function () {
            const builder = createZipBuilder();
            const zipBuffer = await buildZipWithDeadline(builder, []);
            const entries = await extractZipEntries(zipBuffer);

            assert.deepStrictEqual(entries, []);
        });

        test('creates a zip with one file', async function () {
            const builder = createZipBuilder();

            const zipBuffer = await buildZipWithDeadline(builder, [
                { filePath: 'foo.txt', content: 'bar', isExecutable: false }
            ]);
            const entries = await extractZipEntries(zipBuffer);

            assert.deepStrictEqual(entries, [
                {
                    name: 'foo.txt',
                    content: 'bar',
                    unixMode: nonExecutableUnixMode,
                    operatingSystemOfOrigin: unixOperatingSystem
                }
            ]);
        });

        test('marks executable files with the executable unix mode', async function () {
            const builder = createZipBuilder();

            const zipBuffer = await buildZipWithDeadline(builder, [
                { filePath: 'foo.txt', content: 'bar', isExecutable: true }
            ]);
            const entries = await extractZipEntries(zipBuffer);

            assert.deepStrictEqual(entries, [
                {
                    name: 'foo.txt',
                    content: 'bar',
                    unixMode: executableUnixMode,
                    operatingSystemOfOrigin: unixOperatingSystem
                }
            ]);
        });

        test('creates a zip with many nested files', async function () {
            const builder = createZipBuilder();

            const zipBuffer = await buildZipWithDeadline(builder, [
                { filePath: 'root.md', content: 'root', isExecutable: false },
                { filePath: 'documentation/intro.md', content: 'intro', isExecutable: false },
                { filePath: 'documentation/api/index.md', content: 'index', isExecutable: false },
                { filePath: 'documentation/api/v1/get.md', content: 'get', isExecutable: false }
            ]);
            const entries = await extractZipEntries(zipBuffer);

            assert.deepStrictEqual(entries, [
                {
                    name: 'root.md',
                    content: 'root',
                    unixMode: nonExecutableUnixMode,
                    operatingSystemOfOrigin: unixOperatingSystem
                },
                {
                    name: 'documentation/intro.md',
                    content: 'intro',
                    unixMode: nonExecutableUnixMode,
                    operatingSystemOfOrigin: unixOperatingSystem
                },
                {
                    name: 'documentation/api/index.md',
                    content: 'index',
                    unixMode: nonExecutableUnixMode,
                    operatingSystemOfOrigin: unixOperatingSystem
                },
                {
                    name: 'documentation/api/v1/get.md',
                    content: 'get',
                    unixMode: nonExecutableUnixMode,
                    operatingSystemOfOrigin: unixOperatingSystem
                }
            ]);
        });

        test('passes the static modification time, unix os marker and maximum compression to fflate', async function () {
            const zip = sinon.spy(
                function (
                    data: ZippableFileMap,
                    options: Readonly<Record<string, never>>,
                    callback: FlateCallback
                ): void {
                    runFflateZip(data, options, callback);
                }
            );
            const builder = createZipBuilder(zip);

            await buildZipWithDeadline(builder, [ { filePath: 'foo.txt', content: 'bar', isExecutable: false } ]);

            const [ data, options ] = zip.firstCall.args;
            assert.deepStrictEqual(data, {
                'foo.txt': [
                    encodeText('bar'),
                    {
                        os: unixOperatingSystem,
                        attrs: nonExecutableUnixMode * highBytesScale,
                        mtime: staticFileModificationTimestamp,
                        level: maximumCompressionLevel
                    }
                ]
            });
            assert.deepStrictEqual(options, {});
        });
    });

    suite('binary files', function () {
        test('includes raw bytes alongside inline file descriptions', async function () {
            const builder = createZipBuilder();
            const zipBuffer = await buildZipWithDeadline(builder, [
                { filePath: 'index.js', content: 'console.log(0);', isExecutable: false },
                {
                    filePath: 'node_modules/package/main.js',
                    content: Buffer.from('vendored-bytes', 'utf8'),
                    isExecutable: false
                }
            ]);
            const entries = await extractZipEntries(zipBuffer);

            assert.deepStrictEqual(entries, [
                {
                    name: 'index.js',
                    content: 'console.log(0);',
                    unixMode: nonExecutableUnixMode,
                    operatingSystemOfOrigin: unixOperatingSystem
                },
                {
                    name: 'node_modules/package/main.js',
                    content: 'vendored-bytes',
                    unixMode: nonExecutableUnixMode,
                    operatingSystemOfOrigin: unixOperatingSystem
                }
            ]);
        });

        test('uses executable unix mode for binary archive files', async function () {
            const builder = createZipBuilder();
            const zipBuffer = await buildZipWithDeadline(builder, [ {
                filePath: 'node_modules/package/bin/run.sh',
                content: Buffer.from('#!/bin/sh\necho hi', 'utf8'),
                isExecutable: true
            } ]);
            const entries = await extractZipEntries(zipBuffer);

            assert.deepStrictEqual(entries, [
                {
                    name: 'node_modules/package/bin/run.sh',
                    content: '#!/bin/sh\necho hi',
                    unixMode: executableUnixMode,
                    operatingSystemOfOrigin: unixOperatingSystem
                }
            ]);
        });
    });

    suite('failure handling', function () {
        test('rejects when fflate reports an error', async function () {
            const errorFromFflate = Object.assign(new Error('fflate-failure'), {
                code: 99
            });
            const failingZip = function (
                _data: ZippableFileMap,
                _options: Readonly<Record<string, never>>,
                callback: FlateCallback
            ): void {
                queueMicrotask(function () {
                    callback(errorFromFflate, new Uint8Array());
                });
            };
            const builder = createZipBuilder(failingZip);

            try {
                await buildZipWithDeadline(builder, [ { filePath: 'foo.txt', content: 'bar', isExecutable: false } ]);
                assert.fail('Expected build() to reject but it did not');
            } catch (error: unknown) {
                assert.strictEqual(error, errorFromFflate);
            }
        });
    });
});
