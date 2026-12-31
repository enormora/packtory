import assert from 'node:assert';
import { suite, test } from 'mocha';
import type { LinkedBundle, LinkedBundleResource } from '../../../source/linker/linked-bundle.ts';
import { assertDefined } from '../../../source/test-libraries/deep-subset-assertion.ts';
import { bundleResource, linkedBundle } from '../../../source/test-libraries/bundle-fixtures.ts';
import { createTestEliminator } from '../../../source/test-libraries/eliminator-fixtures.ts';
import { bundleForCodeFile, inputs } from '../../../source/test-libraries/eliminator-test-support.ts';

function resource(inputFilePath: string, targetFilePath: string, content: string): LinkedBundleResource {
    const artifact = bundleResource(inputFilePath, { content, targetFilePath });
    return {
        ...artifact,
        directDependencies: new Set(artifact.moduleReferences.flatMap(function (reference) {
            return reference.type === 'local-code' ? reference.targetFilePath : [];
        })),
        isSubstituted: false
    };
}

function fileManagerResource(): LinkedBundleResource {
    return resource(
        '/source/file-manager/file-manager.ts',
        'file-manager/file-manager.js',
        [
            'import { isExecutableFileMode } from "./permissions.js";',
            '',
            'export function api(mode) {',
            '    return isExecutableFileMode(mode);',
            '}',
            ''
        ]
            .join('\n')
    );
}

function permissionsResource(): LinkedBundleResource {
    return resource(
        '/source/file-manager/permissions.ts',
        'file-manager/permissions.js',
        [
            'export function isExecutableFileMode(mode) {',
            '    return mode === 0o755;',
            '}',
            '',
            'export function unusedPermissionMode() {',
            '    return false;',
            '}',
            ''
        ]
            .join('\n')
    );
}

function packageBundleWithMainEntry(
    entry: LinkedBundleResource,
    contents: readonly LinkedBundleResource[]
): LinkedBundle {
    return linkedBundle({
        name: 'package',
        contents,
        roots: {
            main: {
                javaScript: {
                    content: entry.fileDescription.content,
                    isExecutable: false,
                    inputFilePath: entry.fileDescription.inputFilePath,
                    targetFilePath: entry.fileDescription.targetFilePath
                }
            }
        },
        surface: { mode: 'implicit', defaultModuleRoot: 'main' }
    });
}

function fileManagerBundle(): LinkedBundle {
    const fileManager = fileManagerResource();
    return packageBundleWithMainEntry(fileManager, [ fileManager, permissionsResource() ]);
}

async function assertUnusedPermissionIsEliminated(bundle: LinkedBundle): Promise<void> {
    const eliminator = createTestEliminator();
    const [ analyzed ] = await eliminator.eliminate(inputs(bundle));
    const emittedPermissions = analyzed?.contents.find(function (candidate) {
        return candidate.fileDescription.targetFilePath === 'dist/permissions.js';
    });

    assertDefined(emittedPermissions);
    assert.strictEqual(emittedPermissions.fileDescription.content.includes('allowed'), true);
    assert.strictEqual(emittedPermissions.fileDescription.content.includes('unused'), false);
}

suite('published artifact dead code elimination regressions', function () {
    test('eliminate resolves emitted js imports against js target paths from ts source identities', async function () {
        const eliminator = createTestEliminator();
        const [ analyzed ] = await eliminator.eliminate(inputs(fileManagerBundle()));
        const emittedPermissions = analyzed?.contents.find(function (entry) {
            return entry.fileDescription.targetFilePath === 'file-manager/permissions.js';
        });

        assertDefined(emittedPermissions);
        assert.strictEqual(emittedPermissions.fileDescription.inputFilePath, '/source/file-manager/permissions.ts');
        assert.strictEqual(emittedPermissions.fileDescription.content.includes('isExecutableFileMode'), true);
        assert.strictEqual(emittedPermissions.fileDescription.content.includes('unusedPermissionMode'), false);
        assert.deepStrictEqual(emittedPermissions.analysis.survivingBindings, new Set([ 'isExecutableFileMode' ]));
    });

    test('eliminate resolves emitted imports from source-map authored input paths by target path', async function () {
        const entry = resource(
            '/workspace/source/file-manager.ts',
            'dist/file-manager.js',
            'import { allowed } from "./permissions.js";\nexport const api = allowed;\n'
        );
        const bundle = packageBundleWithMainEntry(entry, [
            entry,
            resource(
                '/workspace/source/permissions.ts',
                'dist/permissions.js',
                'export function allowed() { return true; }\nexport const unused = false;\n'
            )
        ]);

        await assertUnusedPermissionIsEliminated(bundle);
    });

    test('eliminate resolves emitted imports when source-map authored files are absent', async function () {
        const entry = resource(
            '/build/index.js',
            'dist/index.js',
            'import { allowed } from "./permissions.js";\nexport const api = allowed;\n'
        );
        const map = resource(
            '/build/index.js.map',
            'dist/index.js.map',
            JSON.stringify({
                version: 3,
                file: 'index.js',
                sources: [ '../source/index.ts' ],
                sourcesContent: undefined,
                names: [],
                mappings: ''
            })
        );
        const bundle = packageBundleWithMainEntry(entry, [
            entry,
            resource(
                '/build/permissions.js',
                'dist/permissions.js',
                'export function allowed() { return true; }\nexport const unused = false;\n'
            ),
            map
        ]);

        await assertUnusedPermissionIsEliminated(bundle);
    });

    test('eliminate keeps a local function named by a surviving local export declaration', async function () {
        const eliminator = createTestEliminator();
        const content = [
            'function arePureCallArguments() {}',
            '',
            'function unused() {}',
            '',
            'export { arePureCallArguments };',
            ''
        ]
            .join('\n');
        const bundle = bundleForCodeFile({
            name: 'package',
            inputFilePath: '/source/imported-expression-origin.ts',
            targetFilePath: 'dead-code-eliminator/imported-expression-origin.js',
            content
        });

        const [ analyzed ] = await eliminator.eliminate(inputs(bundle));
        const emitted = analyzed?.contents[0];

        assertDefined(emitted);
        assert.strictEqual(emitted.fileDescription.content.includes('function arePureCallArguments()'), true);
        assert.strictEqual(emitted.fileDescription.content.includes('function unused()'), false);
        assert.strictEqual(emitted.fileDescription.content.includes('export { arePureCallArguments };'), true);
    });
});
