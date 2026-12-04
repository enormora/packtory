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

function readCompilerProjects(configFile: string): ReadonlyMap<string, ts.ParsedCommandLine> {
    const projects = new Map<string, ts.ParsedCommandLine>();
    breadthFirstClosure(
        [ configFile ],
        function (currentConfig) {
            const project = readCompilerProject(currentConfig);
            projects.set(path.relative(path.dirname(configFile), currentConfig), project);
            return project.projectReferences?.map(ts.resolveProjectReferencePath) ?? [];
        },
        undefined,
        undefined
    );
    return projects;
}

type CompilerProjectDescription = {
    readonly compilerOptions: Readonly<ts.CompilerOptions>;
    readonly files: readonly string[];
    readonly references: readonly string[];
};
type CompilerProjectDirectories = { readonly build: string; readonly mutation: string; };

function describeCompilerProject(
    project: Readonly<ts.ParsedCommandLine>,
    directory: string
): CompilerProjectDescription {
    const { configFilePath, noEmitOnError, ...compilerOptions } = project.options;
    const references = (project.projectReferences ?? []).map(function (reference) {
        return path.relative(directory, ts.resolveProjectReferencePath(reference));
    });
    return { compilerOptions, files: project.fileNames, references };
}

function verifyMutationProject(
    file: string,
    build: Readonly<ts.ParsedCommandLine>,
    mutation: Readonly<ts.ParsedCommandLine> | undefined,
    directories: CompilerProjectDirectories
): void {
    if (mutation === undefined) {
        assert.fail(`Missing mutation project: ${file}`);
    }
    assert.strictEqual(mutation.options.noEmitOnError, false, file);
    if (build.fileNames.length > 0) {
        assert.strictEqual(build.options.noEmitOnError, true, file);
    }
    assert.deepStrictEqual(
        describeCompilerProject(mutation, directories.mutation),
        describeCompilerProject(build, directories.build),
        file
    );
}

function comparePaths(left: string, right: string): number {
    return left.localeCompare(right);
}

suite('source compiler projects', function () {
    test('assigns every TypeScript source file to exactly one project', function () {
        const source = path.resolve(import.meta.dirname, '../../source');
        const files = ts.sys.readDirectory(source, [ '.ts' ], [], [ '**/*.ts' ]);
        const projects = readCompilerProjects(path.join(source, 'tsconfig.json'));
        const inputs = projects
            .values()
            .flatMap(function (project) {
                return project.fileNames.filter(function (file) {
                    return file.endsWith('.ts');
                });
            })
            .toArray();
        assert.deepStrictEqual(inputs.toSorted(comparePaths), files.toSorted(comparePaths));
    });

    test('checks the same projects during mutation testing and keeps build emission strict', function () {
        const workspace = path.resolve(import.meta.dirname, '../..');
        const directories = { build: workspace, mutation: path.join(workspace, '.github/mutation-typescript') };
        const buildProjects = readCompilerProjects(path.join(workspace, 'tsconfig.json'));
        const mutationProjects = readCompilerProjects(path.join(directories.mutation, 'tsconfig.json'));
        assert.deepStrictEqual(mutationProjects.keys().toArray(), buildProjects.keys().toArray());
        for (const [ file, build ] of buildProjects) {
            verifyMutationProject(file, build, mutationProjects.get(file), directories);
        }
    });
});
