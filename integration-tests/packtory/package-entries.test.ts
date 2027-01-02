import assert from 'node:assert';
import { mkdir, mkdtempDisposable, readFile, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { suite, test } from 'mocha';
import { packAllPackages, type PacktoryConfiguration } from '../../source/packages/packtory/packtory.entry-point.ts';

const sourceMap = JSON.stringify({
    version: 3,
    file: 'parse.js',
    sources: [ 'parse.ts' ],
    names: [],
    mappings: 'AAAA'
});
const sources = {
    'parse.js': '#!/usr/bin/env node\nexport const parser = "test";\n//# sourceMappingURL=parse.js.map\n',
    'parse.js.map': sourceMap,
    'parser-types.d.mts': 'export declare const parser: string;\n',
    'schema.json': '{"type":"string"}',
    'worker.js': 'export const worker = "test";\n'
};

function packageConfiguration(sourcesFolder: string): PacktoryConfiguration {
    const parser = {
        source: { javaScript: 'parse.js', declarationFile: 'parser-types.d.mts' },
        specifiers: [ '.', './parse' ],
        binNames: [ 'parse' ]
    } as const;
    const publicEntries = { parser, schema: { source: { json: 'schema.json' }, specifiers: [ './schema' ] } } as const;
    const privateEntries = { worker: { javaScript: 'worker.js' } };
    return {
        commonPackageSettings: {
            sourcesFolder,
            mainPackageManifest: { type: 'module' },
            publishSettings: { access: 'public' },
            deadCodeElimination: { enabled: false },
            includeSourceMapFiles: true
        },
        packages: [
            { name: 'parser', publicEntries, privateEntries },
            { name: 'parser-without-maps', publicEntries, privateEntries, includeSourceMapFiles: false }
        ]
    };
}

async function packEntries(project: string): Promise<string> {
    const sourcesFolder = path.join(project, 'source');
    await mkdir(sourcesFolder);
    await Promise.all(
        Object.entries(sources).map(async function ([ name, content ]) {
            await writeFile(path.join(sourcesFolder, name), content);
        })
    );
    const outputPath = path.join(project, 'packed');
    const { result } = await packAllPackages(packageConfiguration(sourcesFolder), {
        outputPath,
        version: '1.0.0',
        vendorDependencies: false
    });
    assert.ok(result.isOk, JSON.stringify(result));
    return outputPath;
}

suite('pack package entries', function () {
    test('packages named module, executable, JSON and private entry sources', async function () {
        await using project = await mkdtempDisposable(path.join(tmpdir(), 'packtory-package-entries-'));
        const output = await packEntries(project.path);
        const parser = path.join(output, 'parser');
        const manifest: unknown = JSON.parse(await readFile(path.join(parser, 'package.json'), 'utf8'));
        const entry = { types: './parser-types.d.mts', import: './parse.js' };
        const files = await readdir(parser);
        const packagedFiles = files.toSorted(function (left, right) {
            return left.localeCompare(right);
        });
        assert.partialDeepStrictEqual(
            { manifest, files: packagedFiles },
            {
                manifest: {
                    exports: { '.': entry, './parse': entry, './schema': './schema.json' },
                    bin: { parse: './parse.js' }
                },
                files: [ 'package.json', 'parse.js', 'parse.js.map', 'parser-types.d.mts', 'schema.json', 'worker.js' ]
            }
        );
    });

    test('applies common source maps and a package override to packages with named entries', async function () {
        await using project = await mkdtempDisposable(path.join(tmpdir(), 'packtory-entry-source-maps-'));
        const output = await packEntries(project.path);
        const inherited = await readdir(path.join(output, 'parser'));
        const overridden = await readdir(path.join(output, 'parser-without-maps'));
        assert.deepStrictEqual(
            [ inherited.includes('parse.js.map'), overridden.includes('parse.js.map') ],
            [ true, false ]
        );
    });
});
