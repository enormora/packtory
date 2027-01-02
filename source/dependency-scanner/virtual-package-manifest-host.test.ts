/* eslint-disable node/no-sync -- exercises the ts-morph synchronous file-system interface */
import assert from 'node:assert';
import path from 'node:path';
import { suite, test } from 'mocha';
import { InMemoryFileSystemHost } from 'ts-morph';
import type { MainPackageManifest } from '../configuration/package-manifest.ts';
import { createDelegatingFileSystemHost } from '../test-libraries/delegating-file-system-host.ts';
import { createVirtualPackageManifestHost } from './virtual-package-manifest-host.ts';

const stubMainPackageManifest: MainPackageManifest = { type: 'module' };

suite('virtual-package-json-host', function () {
    test('createVirtualPackageManifestHost reports the virtual package.json as existing', async function () {
        const host = createVirtualPackageManifestHost(
            createDelegatingFileSystemHost(new Map()),
            '/p',
            stubMainPackageManifest
        );
        const packageManifestPath = path.resolve('/p', 'package.json');

        assert.strictEqual(host.fileExistsSync(packageManifestPath), true);
        assert.strictEqual(await host.fileExists(packageManifestPath), true);
    });

    test('createVirtualPackageManifestHost serves the serialized main package.json content', async function () {
        const host = createVirtualPackageManifestHost(
            createDelegatingFileSystemHost(new Map()),
            '/p',
            stubMainPackageManifest
        );
        const packageManifestPath = path.resolve('/p', 'package.json');

        assert.deepStrictEqual(JSON.parse(host.readFileSync(packageManifestPath, 'utf8')), stubMainPackageManifest);
        assert.deepStrictEqual(JSON.parse(await host.readFile(packageManifestPath, 'utf8')), stubMainPackageManifest);
    });

    test('createVirtualPackageManifestHost keeps the methods that the wrapped host inherits', function () {
        const host = createVirtualPackageManifestHost(new InMemoryFileSystemHost(), '/p', stubMainPackageManifest);

        assert.strictEqual(host.getCurrentDirectory(), '/');
    });

    test('createVirtualPackageManifestHost delegates unrelated file reads to the wrapped host', async function () {
        const records = new Map([ [ '/other.txt', 'hello' ] ]);
        const host = createVirtualPackageManifestHost(
            createDelegatingFileSystemHost(records),
            '/p',
            stubMainPackageManifest
        );

        assert.strictEqual(host.readFileSync('/other.txt'), 'hello');
        assert.strictEqual(await host.readFile('/other.txt'), 'hello');
    });

    test('createVirtualPackageManifestHost delegates fileExists calls for unrelated paths to the wrapped host', async function () {
        const records = new Map([ [ '/other.txt', 'hello' ] ]);
        const host = createVirtualPackageManifestHost(
            createDelegatingFileSystemHost(records),
            '/p',
            stubMainPackageManifest
        );

        assert.strictEqual(host.fileExistsSync('/other.txt'), true);
        assert.strictEqual(await host.fileExists('/other.txt'), true);
        assert.strictEqual(host.fileExistsSync('/missing.txt'), false);
    });
});
