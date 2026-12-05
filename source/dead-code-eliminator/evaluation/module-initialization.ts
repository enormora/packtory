import {
    Node as TypeScriptMorphNode,
    VariableDeclarationKind,
    type ExportAssignment,
    type Expression,
    type SourceFile,
    type Statement,
    type VariableDeclaration,
    type VariableStatement
} from 'ts-morph';
import type { RuntimeModuleResolver } from '../runtime-module-resolution.ts';
import { returnCreationIsPure } from '../liveness/builder-return.ts';
import { pureDeclarationKinds } from '../syntax-kind-sets.ts';
import { maximumEvaluationDepth } from './evaluation-context.ts';
import { runtimeImportBindings } from './runtime-import-bindings.ts';

type InitializationProof = (expression: Expression) => boolean;

function variableInitializationBoundary(
    statement: VariableStatement,
    prove: InitializationProof
): number {
    const kinds = [ VariableDeclarationKind.Const, VariableDeclarationKind.Let, VariableDeclarationKind.Var ];
    if (!kinds.includes(statement.getDeclarationKind())) {
        return statement.getStart() + 1;
    }
    const unsafe = statement.getDeclarations().find(function (declaration) {
        const initializer = declaration.getInitializer();
        return !TypeScriptMorphNode.isIdentifier(declaration.getNameNode()) ||
            initializer !== undefined && !prove(initializer);
    });
    return unsafe?.getEnd() ?? Number.POSITIVE_INFINITY;
}

function statementInitializationBoundary(statement: Statement, prove: InitializationProof): number {
    if (TypeScriptMorphNode.isVariableStatement(statement)) {
        return variableInitializationBoundary(statement, prove);
    }
    const safe =
        TypeScriptMorphNode.isExpressionStatement(statement) || TypeScriptMorphNode.isExportAssignment(statement)
            ? prove(statement.getExpression())
            : pureDeclarationKinds.has(statement.getKind()) || TypeScriptMorphNode.isImportDeclaration(statement);
    return safe ? Number.POSITIVE_INFINITY : statement.getStart() + 1;
}

function initializedImports(source: SourceFile): ReadonlySet<TypeScriptMorphNode> {
    const bindings = new Set<TypeScriptMorphNode>();
    for (const declaration of source.getImportDeclarations()) {
        for (const binding of runtimeImportBindings(declaration)) {
            bindings.add(binding);
        }
    }
    return bindings;
}

type SourceEvaluation = { readonly canDiscard: InitializationProof; };
type SourceEvaluator = (source: SourceFile) => SourceEvaluation;

function initializationBoundary(sourceFile: SourceFile, evaluateSource: SourceEvaluator): number {
    if (sourceFile.isDeclarationFile()) {
        return 0;
    }
    const evaluation = evaluateSource(sourceFile);
    const imports = initializedImports(sourceFile);
    const prove: InitializationProof = function (expression) {
        return evaluation.canDiscard(expression) || returnCreationIsPure(expression, imports);
    };
    for (const statement of sourceFile.getStatements()) {
        const boundary = statementInitializationBoundary(statement, prove);
        if (boundary !== Number.POSITIVE_INFINITY) {
            return boundary;
        }
    }
    return Number.POSITIVE_INFINITY;
}

function initializationDependencies(sourceFile: SourceFile): readonly string[] {
    const specifiers: string[] = [];
    for (const declaration of [ ...sourceFile.getImportDeclarations(), ...sourceFile.getExportDeclarations() ]) {
        const specifier = declaration.isTypeOnly() ? undefined : declaration.getModuleSpecifierValue();
        if (specifier !== undefined) {
            specifiers.push(specifier);
        }
    }
    return specifiers;
}

type InitializationGraph = {
    readonly dependenciesOf: (source: SourceFile) => readonly string[];
    readonly resolveModule: RuntimeModuleResolver;
    readonly prefixIsSafe: (source: SourceFile, limit: number) => boolean;
};

function initializationReaches(
    root: SourceFile,
    initializedThrough: number,
    graph: InitializationGraph
): boolean {
    const completed = new Set<SourceFile>();
    function initializes(sourceFile: SourceFile, limit: number, remainingDepth: number): boolean {
        if (remainingDepth === 0) {
            return false;
        }
        if (completed.has(sourceFile)) {
            return true;
        }
        const initialized = graph.dependenciesOf(sourceFile).every(function (specifier) {
            if (specifier.startsWith('node:')) {
                return true;
            }
            const dependency = graph.resolveModule(specifier, sourceFile);
            return dependency !== undefined && initializes(dependency, dependency.getEnd(), remainingDepth - 1);
        }) && graph.prefixIsSafe(sourceFile, limit);
        if (!initialized) {
            return false;
        }
        completed.add(sourceFile);
        return true;
    }
    return initializes(root, initializedThrough, maximumEvaluationDepth);
}

type ModuleInitialization = {
    readonly initializesBinding: (declaration: ExportAssignment | VariableDeclaration) => boolean;
    readonly dependenciesInitialize: (source: SourceFile) => boolean;
};

export function createModuleInitialization(
    resolveModule: RuntimeModuleResolver,
    evaluateSource: SourceEvaluator
): ModuleInitialization {
    const boundaries = new WeakMap<SourceFile, number>();
    const dependencies = new WeakMap<SourceFile, readonly string[]>();
    const graph: InitializationGraph = {
        resolveModule,
        dependenciesOf(source) {
            const specifiers = dependencies.get(source) ?? initializationDependencies(source);
            dependencies.set(source, specifiers);
            return specifiers;
        },
        prefixIsSafe(source, limit) {
            const boundary = boundaries.get(source) ?? initializationBoundary(source, evaluateSource);
            boundaries.set(source, boundary);
            return limit < boundary;
        }
    };
    return {
        initializesBinding(declaration) {
            return initializationReaches(
                declaration.getSourceFile(),
                declaration.getEnd(),
                graph
            );
        },
        dependenciesInitialize(source) {
            return initializationReaches(source, source.getStart(), graph);
        }
    };
}

export function createModuleCompletionOrder(
    resolveModule: RuntimeModuleResolver,
    completesSynchronously: (source: SourceFile) => boolean
): (source: SourceFile) => boolean {
    const graph: InitializationGraph = {
        resolveModule,
        dependenciesOf: initializationDependencies,
        prefixIsSafe: completesSynchronously
    };
    const ordered = new WeakMap<SourceFile, boolean>();
    return function (source) {
        const result = ordered.get(source) ?? initializationReaches(source, source.getEnd(), graph);
        ordered.set(source, result);
        return result;
    };
}
