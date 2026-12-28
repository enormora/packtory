import assert from 'node:assert';
import { suite, test } from 'mocha';
import { fake } from 'sinon';
import { DiagnosticCategory, InMemoryFileSystemHost } from 'ts-morph';
import {
    createDeclarationProjectFactory,
    type DeclarationProject,
    type DeclarationProjectDependencies
} from './type-script-declaration-project.ts';

type DeclarationCompiler = ReturnType<DeclarationProjectDependencies['createProject']>;
type DeclarationSourceFile = ReturnType<DeclarationCompiler['getSourceFileOrThrow']>;
type CompilerDiagnostic = ReturnType<DeclarationSourceFile['getPreEmitDiagnostics']>[number];
type DiagnosticLocation = NonNullable<ReturnType<CompilerDiagnostic['getSourceFile']>>;

type DiagnosticSource = {
    readonly filePath: string;
    readonly line: number;
};

const indexDeclaration: DiagnosticSource = {
    filePath: '/workspace/.packtory-type-integrity/node_modules/package/index.d.ts',
    line: 1
};

function createDiagnosticLocation(source: DiagnosticSource): DiagnosticLocation {
    return {
        getFilePath: fake.returns(source.filePath),
        getLineAndColumnAtPos: fake.returns({ line: source.line })
    };
}

type FakeDiagnosticParts = {
    readonly sourceFile: DiagnosticLocation | undefined;
    readonly start: number | undefined;
    readonly code: number;
    readonly messageText: CompilerDiagnostic['compilerObject']['messageText'];
};

function createFakeDiagnostic(parts: FakeDiagnosticParts): CompilerDiagnostic {
    return {
        getSourceFile() {
            return parts.sourceFile;
        },
        getStart() {
            return parts.start;
        },
        getCode() {
            return parts.code;
        },
        compilerObject: { messageText: parts.messageText }
    };
}

function projectWithDiagnostics(
    diagnostics: readonly CompilerDiagnostic[]
): DeclarationProject {
    const createProjects = createDeclarationProjectFactory({
        createProject() {
            return {
                createSourceFile: fake(),
                getSourceFileOrThrow() {
                    return {
                        getImportDeclarations: fake.returns([]),
                        getExportDeclarations: fake.returns([]),
                        getPreEmitDiagnostics: fake.returns(diagnostics)
                    };
                }
            };
        },
        fileSystemHost: new InMemoryFileSystemHost(),
        packageResolutionBaseFolder: '/workspace'
    }, false);
    return createProjects('package', [], [])[0] ?? assert.fail('Expected a declaration project');
}

suite('declaration project diagnostics', function () {
    test('listDiagnostics() reports package-relative paths, lines, codes and messages', function () {
        const compilerDiagnostics = [
            createFakeDiagnostic({
                sourceFile: createDiagnosticLocation({
                    filePath: '/workspace/.packtory-type-integrity/node_modules/package/nested/index.d.ts',
                    line: 7
                }),
                start: 42,
                code: 2305,
                messageText: 'Module has no exported member'
            }),
            createFakeDiagnostic({
                sourceFile: createDiagnosticLocation(indexDeclaration),
                start: 0,
                code: 2304,
                messageText: 'Cannot find name in another declaration'
            })
        ];

        const diagnostics = projectWithDiagnostics(compilerDiagnostics).listDiagnostics(
            new Set([ 'nested/index.d.ts' ])
        );

        assert.deepStrictEqual(diagnostics, [
            {
                declarationPath: 'nested/index.d.ts',
                line: 7,
                code: 2305,
                message: 'Module has no exported member'
            }
        ]);
    });

    test('listDiagnostics() flattens nested diagnostic message chains', function () {
        const compilerDiagnostics = [
            createFakeDiagnostic({
                sourceFile: createDiagnosticLocation(indexDeclaration),
                start: 0,
                code: 2430,
                messageText: {
                    messageText: 'Interface incorrectly extends interface',
                    category: DiagnosticCategory.Error,
                    code: 2430,
                    next: [ {
                        messageText: 'Types of property are incompatible',
                        category: DiagnosticCategory.Error,
                        code: 2326
                    } ]
                }
            })
        ];

        const diagnostics = projectWithDiagnostics(compilerDiagnostics).listDiagnostics(new Set([ 'index.d.ts' ]));

        assert.deepStrictEqual(
            diagnostics.map(function (diagnostic) {
                return diagnostic.message;
            }),
            [ 'Interface incorrectly extends interface\n  Types of property are incompatible' ]
        );
    });

    test('listDiagnostics() drops diagnostics without a location', function () {
        const compilerDiagnostics = [
            createFakeDiagnostic({ sourceFile: undefined, start: 0, code: 2305, messageText: 'no source file' }),
            createFakeDiagnostic({
                sourceFile: createDiagnosticLocation(indexDeclaration),
                start: undefined,
                code: 2305,
                messageText: 'no start position'
            })
        ];

        const diagnostics = projectWithDiagnostics(compilerDiagnostics).listDiagnostics(new Set([ 'index.d.ts' ]));

        assert.deepStrictEqual(diagnostics, []);
    });
});
