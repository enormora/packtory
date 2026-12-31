import assert from 'node:assert';
import { suite, test } from 'mocha';
import type { Project, SourceFile, Statement } from 'ts-morph';
import { createProject } from '../../test-libraries/typescript-project.ts';
import { globalObjectRoot, type GlobalObjectWriters, type StateRoot } from './global-object.ts';
import { createPackageStateTrust, type PackageStateTrust } from './package-state-trust.ts';

const packageRoot = '/project/node_modules/color-lib';
const importTool = 'import { tool } from "color-lib";';
const readValue = `${importTool}\nconst value = tool.read();`;

type BundleFiles = Readonly<Record<string, string>>;

function createBundle(files: BundleFiles): Project {
    return createProject({
        withFiles: [
            { filePath: `${packageRoot}/package.json`, content: '{"type":"module","exports":"./index.js"}' },
            { filePath: `${packageRoot}/index.js`, content: 'export const tool = {};\nexport default {};' },
            { filePath: '/project/node_modules/other-lib/package.json', content: '{"exports":"./index.js"}' },
            { filePath: '/project/node_modules/other-lib/index.js', content: 'export const other = {};' },
            ...Object.entries(files).map(function ([ name, content ]) {
                return { filePath: `/project/source/${name}`, content };
            })
        ]
    });
}

function resolveInBundle(specifier: string, importer: SourceFile): SourceFile | undefined {
    const filePath = specifier.startsWith('./')
        ? `/project/source/${specifier.slice(2)}`
        : `/project/node_modules/${specifier}/index.js`;
    return importer.getProject().getSourceFile(filePath);
}

function keepsState(statement: Statement): boolean {
    return !statement.getText().includes('replace()');
}

const noWriters: GlobalObjectWriters = { bundleWritesGlobals: false, packageRoots: [] };

function trustIn(project: Project, writers: GlobalObjectWriters): PackageStateTrust {
    return createPackageStateTrust(project.getSourceFiles(), resolveInBundle, keepsState, function () {
        return writers;
    });
}

function valueStatement(project: Project): Statement {
    return project
        .getSourceFileOrThrow('/project/source/index.js')
        .getVariableDeclarationOrThrow('value')
        .getVariableStatementOrThrow();
}

function trustsValue(files: BundleFiles, root: StateRoot, writers: GlobalObjectWriters): boolean {
    const project = createBundle(files);
    return trustIn(project, writers).trustsAt(root, valueStatement(project));
}

suite('package state trust', function () {
    for (
        const [ name, files, expected ] of [
            [ 'nothing runs before', { 'index.js': readValue }, true ],
            [
                'an earlier statement changes the state',
                { 'index.js': `${importTool}\ntool.replace();\nconst value = tool.read();` },
                false
            ],
            [ 'a later statement changes the state', { 'index.js': `${readValue}\ntool.replace();` }, true ],
            [
                'the same statement changes the state',
                { 'index.js': `${importTool}\nconst first = tool.replace(), value = tool.read();` },
                false
            ],
            [
                'an earlier statement keeps the state',
                { 'index.js': `${importTool}\ntool.read();\nconst value = tool.read();` },
                true
            ],
            [
                'an earlier statement only uses another package',
                {
                    'index.js': `${importTool}\nimport { other } from "other-lib";\nother.replace();\n` +
                        'const value = tool.read();'
                },
                true
            ],
            [
                'an earlier call reaches the package through a bundle function',
                {
                    'index.js': `${importTool}\nfunction helper() { tool.read(); }\nhelper.replace();\n` +
                        'const value = tool.read();'
                },
                false
            ],
            [
                'mutually recursive functions never reach the package',
                {
                    'index.js': `${importTool}\nfunction first() { second(); }\nfunction second() { first(); }\n` +
                        'first.replace();\nconst value = tool.read();'
                },
                true
            ],
            [
                'only a declaration file connects an earlier call to the package',
                {
                    'index.js': `${importTool}\nhelper.replace();\nconst value = tool.read();`,
                    'helper.d.ts': 'declare const helper: typeof import("color-lib").tool;'
                },
                true
            ]
        ] as const
    ) {
        test(`${expected ? 'trusts' : 'distrusts'} a package when ${name}`, function () {
            assert.strictEqual(trustsValue(files, packageRoot, noWriters), expected);
        });
    }

    suite('module order', function () {
        const replaceTool = `${importTool}\ntool.replace();`;
        for (
            const [ name, files, expected ] of [
                [ 'an unordered module', { 'index.js': readValue, 'sibling.js': replaceTool }, false ],
                [
                    'an importer',
                    { 'index.js': readValue, 'entry.js': `import "./index.js";\n${replaceTool}` },
                    true
                ],
                [
                    'another package',
                    { 'index.js': readValue, '../node_modules/other-lib/setup.js': replaceTool },
                    true
                ],
                [
                    'a declaration file',
                    { 'index.js': readValue, 'types.d.ts': replaceTool },
                    true
                ],
                [
                    'an importer next to a module that never uses the package',
                    {
                        'index.js': readValue,
                        'unrelated.js': 'export const unrelated = 1;',
                        'entry.js': `import "./index.js";\n${replaceTool}`
                    },
                    true
                ],
                [
                    'a transitive importer',
                    {
                        'index.js': readValue,
                        'middle.js': 'import "./index.js";',
                        'entry.js': `import "./middle.js";\n${replaceTool}`
                    },
                    true
                ],
                [
                    'a cyclic importer',
                    {
                        'index.js': `import "./entry.js";\n${readValue}`,
                        'entry.js': `import "./index.js";\n${replaceTool}`
                    },
                    false
                ],
                [
                    'an importer next to an unresolvable import',
                    {
                        'index.js': `import "./missing.js";\n${readValue}`,
                        'entry.js': `import "./index.js";\n${replaceTool}`
                    },
                    true
                ],
                [
                    'a later statement that may run before an unordered module',
                    { 'index.js': `${readValue}\ntool.replace();`, 'sibling.js': `${importTool}\ntool.read();` },
                    false
                ]
            ] as const
        ) {
            test(`${expected ? 'trusts' : 'distrusts'} a package that ${name} changes`, function () {
                assert.strictEqual(trustsValue(files, packageRoot, noWriters), expected);
            });
        }
    });

    test('ignores a statement that was removed after trust was established', function () {
        const project = createBundle({ 'index.js': `${importTool}\ntool.replace();\nconst value = tool.read();` });
        const trust = trustIn(project, noWriters);
        const value = valueStatement(project);
        trust.trustsAt(packageRoot, value);
        const source = project.getSourceFileOrThrow('/project/source/index.js');
        source.getStatements()[1]?.remove();
        source.addVariableStatement({ declarations: [ { name: 'updated', initializer: 'tool.read()' } ] });
        const updated = source.getVariableDeclarationOrThrow('updated').getVariableStatementOrThrow();
        assert.strictEqual(trust.trustsAt(packageRoot, updated), true);
    });

    suite('global object', function () {
        const replacedBefore = { 'index.js': `${importTool}\ntool.replace();\nconst value = tool.read();` };
        for (
            const [ name, files, writers, expected ] of [
                [ 'nothing writes globals', replacedBefore, noWriters, true ],
                [
                    'the bundle writes globals',
                    { 'index.js': readValue },
                    { bundleWritesGlobals: true, packageRoots: [] },
                    false
                ],
                [
                    'an unchanged package writes globals',
                    { 'index.js': readValue },
                    { bundleWritesGlobals: false, packageRoots: [ packageRoot ] },
                    true
                ],
                [
                    'a changed package writes globals',
                    replacedBefore,
                    { bundleWritesGlobals: false, packageRoots: [ packageRoot ] },
                    false
                ]
            ] as const
        ) {
            test(`${expected ? 'trusts' : 'distrusts'} the global object when ${name}`, function () {
                assert.strictEqual(trustsValue(files, globalObjectRoot, writers), expected);
            });
        }
    });

    suite('consumer writes', function () {
        for (
            const [ content, expected ] of [
                [ `${importTool}\nexport function use() { tool.read(); }`, true ],
                [ `${importTool}\nexport function patch() { tool.read = 1; }`, false ],
                [ 'import { tool as alias } from "color-lib";\nexport function patch() { alias.read = 1; }', false ],
                [ 'import tool from "color-lib";\nexport function patch() { tool.read = 1; }', false ],
                [ 'import * as all from "color-lib";\nexport function patch() { all.tool.read = 1; }', false ],
                [ 'import { other } from "other-lib";\nexport function patch() { other.read = 1; }', true ]
            ] as const
        ) {
            test(`${expected ? 'keeps' : 'loses'} the package shape with ${content}`, function () {
                const project = createBundle({ 'index.js': content });
                assert.strictEqual(trustIn(project, noWriters).consumersKeepShape(packageRoot), expected);
            });
        }

        test('distrusts a package whose shape a consumer changes', function () {
            const files = {
                'index.js': readValue,
                'patch.js': `${importTool}\nexport function patch() { tool.read = 1; }`
            };
            assert.strictEqual(trustsValue(files, packageRoot, noWriters), false);
        });
    });
});
