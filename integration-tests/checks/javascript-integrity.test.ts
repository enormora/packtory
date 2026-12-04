import assert from 'node:assert';
import { suite, test } from 'mocha';
import { RealFileSystemHost } from '@ts-morph/common';
import { Project } from 'ts-morph';
import { createDeclarationIntegritySummarizer } from '../../source/checks/rules/type-script-declaration-integrity.ts';
import {
    createDeclarationProjectFactory,
    type DeclarationProjectDependencies
} from '../../source/checks/rules/type-script-declaration-project.ts';
import { createFileSystemAdapters } from '../../source/dependency-scanner/typescript-file-host.ts';
import { checkPublishedPackage as publishedPackage } from '../../source/test-libraries/check-fixtures.ts';
import { manifest } from './published-package-fixtures.ts';

const fileSystemAdapters = createFileSystemAdapters({ fileSystemHost: new RealFileSystemHost() });
const projectDependencies: DeclarationProjectDependencies = {
    createProject(options) {
        return new Project(options);
    },
    fileSystemHost: fileSystemAdapters.fileSystemHostWithoutFilter,
    packageResolutionBaseFolder: process.cwd()
};

suite('JavaScript integrity against the real TypeScript compiler', function () {
    test('checks JavaScript bodies and private JavaScript files independently of declarations', function () {
        const name = 'broken-runtime';
        const packed = publishedPackage(name, manifest(name, { types: './index.d.ts' }), {
            'index.d.ts': 'export declare function build(): unknown;',
            'index.js': 'export function build() { return missingBinding(); }',
            'private.mjs': 'export function read() { return missingValue; }'
        });
        const packages = new Map([ [ name, packed ] ]);
        const summarizeJavaScript = createDeclarationIntegritySummarizer({
            createDeclarationProjects: createDeclarationProjectFactory(projectDependencies, true)
        });

        assert.deepStrictEqual(summarizeJavaScript(name, packed, 'javascript', packages), [
            'Package "broken-runtime" failed TypeScript integrity in JavaScript: index.js:1 TS2304: ' +
            "Cannot find name 'missingBinding'.",
            'Package "broken-runtime" failed TypeScript integrity in JavaScript: private.mjs:1 TS2304: ' +
            "Cannot find name 'missingValue'."
        ]);
    });
});
