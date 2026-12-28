import type { ExecException as ExecuteFileException } from 'node:child_process';
import path from 'node:path';
import {
    ModuleKind,
    ModuleResolutionKind,
    Node as MorphNode,
    type Symbol as MorphSymbol,
    type Project,
    type ProjectOptions,
    ScriptTarget,
    ts as typescript
} from 'ts-morph';
import { errorMessage } from '../../common/error-normalization.ts';
import type { FileManager } from '../../file-manager/file-manager.ts';
import type { ExecutableField } from '../../package-surface/package-shape.ts';
import {
    executableTargetsFromExecutableField,
    runtimeExportsFromExportsField
} from '../../package-surface/published-artifact-targets.ts';
import { typedExportSpecifiers } from './package-type-surface.ts';

export type PackageFolder = {
    readonly name: string;
    readonly folderPath: string;
};

export type TypeExportNames = {
    readonly namespace: readonly string[];
    readonly type: readonly string[];
    readonly value: readonly string[];
};

export type PublicExportApplicationProgrammingInterface = {
    readonly runtimeExportNames: readonly string[];
    readonly runtimeImportError: string;
    readonly specifier: string;
    readonly typeExportNames: TypeExportNames;
};

type PackageApplicationProgrammingInterface = {
    readonly executableTargets: readonly string[];
    readonly name: string;
    readonly publicExports: readonly PublicExportApplicationProgrammingInterface[];
    readonly typeDiagnostics: readonly string[];
};

export type PackageApplicationProgrammingInterfaceInspection = {
    readonly packages: readonly PackageApplicationProgrammingInterface[];
};

export type CanaryPackageOutput = {
    readonly nodeModulesFolder: string;
    readonly nodeTypeDefinitionsFolder: string;
};

export type InspectPackagesInput = CanaryPackageOutput & {
    readonly createProject: (options: ProjectOptions) => Project;
    readonly fileManager: Pick<FileManager, 'checkReadability' | 'listDirectoryEntries' | 'readFile'>;
    readonly runImportProbe: (cwd: string, specifier: string) => Promise<readonly string[]>;
};

type CanaryProcessOptions = {
    readonly cwd: string;
    readonly encoding: 'utf8';
    readonly timeout: number;
};
type CanaryProcessCompletion = (
    error: Readonly<ExecuteFileException> | null,
    output: string,
    errors: string
) => void;
export type CanaryProcessExecutor = (
    command: string,
    args: readonly string[],
    options: CanaryProcessOptions,
    callback: CanaryProcessCompletion
) => unknown;

type TypeInspection = {
    readonly diagnostics: readonly string[];
    readonly exportsBySpecifier: ReadonlyMap<string, TypeExportNames>;
};

type RuntimeNames = {
    readonly error: string;
    readonly names: readonly string[];
};

type Manifest = {
    readonly bin: ExecutableField | undefined;
    readonly exports: unknown;
    readonly name: string;
    readonly types: unknown;
};

const successfulImport = '';

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
    return typeof value === 'object' && value !== null && Object.getPrototypeOf(value) === Object.prototype;
}

function executableFieldFromManifest(value: unknown): ExecutableField | undefined {
    if (typeof value === 'string') {
        return value;
    }
    if (!isRecord(value)) {
        return undefined;
    }
    return Object.fromEntries(
        Object.entries(value).flatMap(function ([ name, target ]) {
            return typeof target === 'string' ? [ [ name, target ] as const ] : [];
        })
    );
}

function parseManifest(content: string, manifestPath: string): Manifest {
    const parsed: unknown = JSON.parse(content);
    if (!isRecord(parsed) || typeof parsed.name !== 'string') {
        throw new Error(`Package manifest "${manifestPath}" is missing a string name`);
    }
    return {
        bin: executableFieldFromManifest(parsed.bin),
        exports: parsed.exports,
        name: parsed.name,
        types: parsed.types
    };
}

async function packageFoldersInScope(
    fileManager: Pick<FileManager, 'listDirectoryEntries'>,
    scopeFolder: string,
    scopeName: string
): Promise<readonly PackageFolder[]> {
    const entries = await fileManager.listDirectoryEntries(scopeFolder);
    return entries
        .filter(function (entry) {
            return entry.isDirectory;
        })
        .map(function (entry) {
            return {
                name: `${scopeName}/${entry.name}`,
                folderPath: path.join(scopeFolder, entry.name)
            };
        });
}

export async function readGeneratedPackageFolders(
    input: Pick<InspectPackagesInput, 'fileManager' | 'nodeModulesFolder'>
): Promise<readonly PackageFolder[]> {
    const readability = await input.fileManager.checkReadability(input.nodeModulesFolder);
    if (!readability.isReadable) {
        throw new Error(`Generated package folder "${input.nodeModulesFolder}" is not readable`);
    }
    const entries = await input.fileManager.listDirectoryEntries(input.nodeModulesFolder);
    const folderGroups = await Promise.all(entries.flatMap(async function (entry): Promise<readonly PackageFolder[]> {
        if (!entry.isDirectory) {
            return [];
        }
        const folderPath = path.join(input.nodeModulesFolder, entry.name);
        return entry.name.startsWith('@')
            ? await packageFoldersInScope(input.fileManager, folderPath, entry.name)
            : [ { name: entry.name, folderPath } ];
    }));
    const folders = folderGroups.flat();
    return folders.toSorted(function (left, right) {
        return left.name.localeCompare(right.name);
    });
}

function diagnosticMessage(diagnostic: Readonly<typescript.Diagnostic>): string {
    const message = typescript.flattenDiagnosticMessageText(diagnostic.messageText, '\n');
    return `TS${diagnostic.code}: ${message}`;
}

function typeSourceFor(specifiers: readonly string[]): string {
    return specifiers
        .map(function (specifier, index) {
            return `import * as api${index} from ${JSON.stringify(specifier)};\nvoid api${index};`;
        })
        .join('\n');
}

function compareStrings(left: string, right: string): number {
    return left.localeCompare(right);
}

function isTypeDeclaration(declaration: MorphNode): boolean {
    return MorphNode.isClassDeclaration(declaration) || MorphNode.isEnumDeclaration(declaration) ||
        MorphNode.isInterfaceDeclaration(declaration) || MorphNode.isTypeAliasDeclaration(declaration);
}

function isValueDeclaration(declaration: MorphNode): boolean {
    return MorphNode.isClassDeclaration(declaration) || MorphNode.isEnumDeclaration(declaration) ||
        MorphNode.isFunctionDeclaration(declaration) || MorphNode.isModuleDeclaration(declaration) ||
        MorphNode.isVariableDeclaration(declaration);
}

function appendSymbolName(
    symbol: Readonly<MorphSymbol>,
    names: TypeExportNames,
    name: string
): TypeExportNames {
    return {
        namespace: symbol.getDeclarations().some(MorphNode.isModuleDeclaration)
            ? [ ...names.namespace, name ]
            : names.namespace,
        type: symbol.getDeclarations().some(isTypeDeclaration)
            ? [ ...names.type, name ]
            : names.type,
        value: symbol.getDeclarations().some(isValueDeclaration)
            ? [ ...names.value, name ]
            : names.value
    };
}

function typeExportNames(symbols: readonly MorphSymbol[]): TypeExportNames {
    const names = symbols.reduce<TypeExportNames>(function (collected, symbol) {
        return appendSymbolName(symbol, collected, symbol.getName());
    }, { namespace: [], type: [], value: [] });
    return {
        namespace: names.namespace.toSorted(compareStrings),
        type: names.type.toSorted(compareStrings),
        value: names.value.toSorted(compareStrings)
    };
}

function isStringArray(value: unknown): value is readonly string[] {
    return Array.isArray(value) && value.every(function (entry) {
        return typeof entry === 'string';
    });
}

function parseImportProbeOutput(output: string): readonly string[] {
    if (output.trim().length === 0) {
        throw new Error('Import probe completed without JSON output');
    }
    const parsed: unknown = JSON.parse(output);
    if (!isStringArray(parsed)) {
        throw new Error('Import probe did not print a string array');
    }
    return parsed;
}

function importProbeFailureMessage(
    error: ExecuteFileException,
    standardOutput: string,
    standardError: string,
    timeoutMilliseconds: number
): string {
    const standardErrorOutput = standardError.trim();
    if (standardErrorOutput.length > 0) {
        return standardErrorOutput;
    }
    const standardOutputOutput = standardOutput.trim();
    if (standardOutputOutput.length > 0) {
        return standardOutputOutput;
    }
    if (error.killed === true && error.signal === 'SIGTERM') {
        return `Import probe timed out after ${String(timeoutMilliseconds)} ms without output.`;
    }
    return error.message;
}

function createTypeProject(
    cwd: string,
    specifiers: readonly string[],
    nodeTypeDefinitionsFolder: string,
    createProject: InspectPackagesInput['createProject']
): Project {
    const project = createProject({
        skipAddingFilesFromTsConfig: true,
        compilerOptions: {
            lib: [ 'lib.esnext.d.ts' ],
            module: ModuleKind.Node16,
            moduleResolution: ModuleResolutionKind.Node16,
            noEmit: true,
            resolveJsonModule: true,
            skipLibCheck: false,
            strict: true,
            target: ScriptTarget.ESNext,
            types: [ 'node' ],
            typeRoots: [ nodeTypeDefinitionsFolder ]
        }
    });
    project.createSourceFile(path.join(path.dirname(cwd), 'packtory-canary-type-probe.mts'), typeSourceFor(specifiers));
    return project;
}

function moduleSymbolExports(project: Project, specifier: string): TypeExportNames {
    const sourceFile = project.getSourceFileOrThrow('packtory-canary-type-probe.mts');
    const declaration = sourceFile.getImportDeclarationOrThrow(specifier);
    const symbol = declaration.getModuleSpecifier().getSymbol();
    return symbol === undefined
        ? { namespace: [], type: [], value: [] }
        : typeExportNames(project.getTypeChecker().getExportsOfModule(symbol));
}

function inspectTypes(
    cwd: string,
    specifiers: readonly string[],
    nodeTypeDefinitionsFolder: string,
    createProject: InspectPackagesInput['createProject']
): TypeInspection {
    if (specifiers.length === 0) {
        return { diagnostics: [], exportsBySpecifier: new Map() };
    }
    const project = createTypeProject(cwd, specifiers, nodeTypeDefinitionsFolder, createProject);
    const diagnostics = project
        .getPreEmitDiagnostics()
        .map(function (diagnostic) {
            return diagnosticMessage(diagnostic.compilerObject);
        })
        .toSorted(compareStrings);
    return {
        diagnostics,
        exportsBySpecifier: new Map(
            specifiers.map(function (specifier) {
                return [ specifier, moduleSymbolExports(project, specifier) ];
            })
        )
    };
}

async function runtimeNamesForTarget(
    input: InspectPackagesInput,
    specifier: string
): Promise<RuntimeNames> {
    try {
        return { error: successfulImport, names: await input.runImportProbe(input.nodeModulesFolder, specifier) };
    } catch (error: unknown) {
        return { error: errorMessage(error), names: [] };
    }
}

async function inspectPackage(
    input: InspectPackagesInput,
    packageFolder: PackageFolder
): Promise<PackageApplicationProgrammingInterface> {
    const manifestPath = path.join(packageFolder.folderPath, 'package.json');
    const manifest = parseManifest(await input.fileManager.readFile(manifestPath), manifestPath);
    const targets = runtimeExportsFromExportsField(manifest.name, manifest.exports);
    const typeInspection = inspectTypes(
        input.nodeModulesFolder,
        await typedExportSpecifiers({
            ...manifest,
            fileManager: input.fileManager,
            packageFolder: packageFolder.folderPath,
            targets
        }),
        input.nodeTypeDefinitionsFolder,
        input.createProject
    );
    const publicExports = await Promise.all(
        targets.map(async function (target): Promise<PublicExportApplicationProgrammingInterface> {
            const runtime = await runtimeNamesForTarget(input, target.specifier);
            return {
                runtimeExportNames: runtime.names,
                runtimeImportError: runtime.error,
                specifier: target.specifier,
                typeExportNames: typeInspection.exportsBySpecifier.get(target.specifier) ?? {
                    namespace: [],
                    type: [],
                    value: []
                }
            };
        })
    );
    return {
        executableTargets: executableTargetsFromExecutableField(manifest.name, manifest.bin).map(function (target) {
            return `${target.name} -> ${target.targetFilePath}`;
        }),
        name: manifest.name,
        publicExports: publicExports.toSorted(function (left, right) {
            return left.specifier.localeCompare(right.specifier);
        }),
        typeDiagnostics: typeInspection.diagnostics
    };
}

export async function inspectPackageFolders(
    input: InspectPackagesInput,
    folders: readonly PackageFolder[]
): Promise<PackageApplicationProgrammingInterfaceInspection> {
    const packages: PackageApplicationProgrammingInterface[] = [];
    for (const packageFolder of folders) {
        packages.push(await inspectPackage(input, packageFolder));
    }
    return { packages };
}

type ImportProbeRuntime = {
    readonly timeoutMilliseconds: number;
    readonly execute: CanaryProcessExecutor;
    readonly processExecutePath: string;
};
async function runImportProbeWithTimeout(
    cwd: string,
    specifier: string,
    runtime: ImportProbeRuntime
): Promise<readonly string[]> {
    const { timeoutMilliseconds, execute, processExecutePath } = runtime;
    const script = `
        try {
            const module = await import(${JSON.stringify(specifier)});
            console.log(JSON.stringify(Object.keys(module).sort()));
        } catch (error) {
            console.error(error instanceof Error ? error.stack ?? error.message : String(error));
            process.exitCode = 1;
        }
    `;
    return new Promise(function (resolve, reject) {
        execute(
            processExecutePath,
            [ '--enable-source-maps', '--input-type=module', '-e', script ],
            { cwd, encoding: 'utf8', timeout: timeoutMilliseconds },
            function (error, standardOutput, standardError) {
                if (error !== null) {
                    reject(
                        new Error(
                            importProbeFailureMessage(
                                error,
                                standardOutput,
                                standardError,
                                timeoutMilliseconds
                            )
                        )
                    );
                    return;
                }
                try {
                    resolve(parseImportProbeOutput(standardOutput));
                } catch (parseError: unknown) {
                    reject(new Error(errorMessage(parseError), { cause: parseError }));
                }
            }
        );
    });
}

export function createNodeImportProbe(
    timeoutMilliseconds: number,
    execute: CanaryProcessExecutor,
    processExecutePath: string
): InspectPackagesInput['runImportProbe'] {
    return async function (cwd, specifier) {
        return runImportProbeWithTimeout(cwd, specifier, { timeoutMilliseconds, execute, processExecutePath });
    };
}
