import assert from 'node:assert';
import path from 'node:path';
import { suite, test } from 'mocha';
import ts from 'typescript';
import { breadthFirstClosure } from '../../source/directed-graph/breadth-first-closure.ts';

function readCompilerProject(configFile: string): ts.ParsedCommandLine {
    const project = ts.getParsedCommandLineOfConfigFile(
        configFile,
        {},
        {
            ...ts.sys,
            onUnRecoverableConfigFileDiagnostic(diagnostic) {
                assert.fail(ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'));
            }
        }
    );
    if (project === undefined) {
        assert.fail(`Unable to read ${configFile}`);
    }
    assert.deepStrictEqual(project.errors, [], configFile);
    return project;
}

function readCompilerInputs(configFile: string): readonly string[] {
    const files: string[] = [];
    breadthFirstClosure(
        [ configFile ],
        function (currentConfig) {
            const project = readCompilerProject(currentConfig);
            files.push(...project.fileNames);
            return project.projectReferences?.map(ts.resolveProjectReferencePath) ?? [];
        },
        undefined,
        undefined
    );
    return files;
}

function comparePaths(left: string, right: string): number {
    return left.localeCompare(right);
}

suite('source compiler projects', function () {
    test('assigns every TypeScript source file to exactly one project', function () {
        const source = path.resolve(import.meta.dirname, '../../source');
        const files = ts.sys.readDirectory(source, [ '.ts' ], [], [ '**/*.ts' ]);
        const inputs = readCompilerInputs(path.join(source, 'tsconfig.json')).filter(function (file) {
            return file.endsWith('.ts');
        });
        assert.deepStrictEqual(inputs.toSorted(comparePaths), files.toSorted(comparePaths));
    });
});
