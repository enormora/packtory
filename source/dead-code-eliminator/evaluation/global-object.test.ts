import assert from 'node:assert';
import { suite, test } from 'mocha';
import { constant } from 'remeda';
import { SyntaxKind, type Identifier, type SourceFile } from 'ts-morph';
import { createProject } from '../../test-libraries/typescript-project.ts';
import type { AbstractValue } from './abstract-value.ts';
import { evaluationEnvironmentOf, registerEvaluationEnvironment } from './evaluation-environment.ts';
import { globalMemberValue, globalValue } from './global-object.ts';
import { evaluated } from './primitive-value.ts';

const bundlePath = '/project/source/index.js';
const packagePath = '/project/node_modules/color-lib/index.js';
const symbolValue: AbstractValue = { value: { intrinsic: 'Symbol', kind: 'function' } };
const registeredGlobalObject = evaluated('global object');

function sourceWithIntactGlobals(filePath: string, content: string): SourceFile {
    const project = createProject({
        withFiles: [
            { filePath, content },
            { filePath: '/project/source/globals.d.ts', content: 'declare var declaredThing: number;' }
        ]
    });
    const source = project.getSourceFileOrThrow(filePath);
    registerEvaluationEnvironment(project, {
        ...evaluationEnvironmentOf(source),
        intrinsics: { isIntact: constant(true), holdsOnlyBuiltInMembers: constant(true) },
        globalObject: registeredGlobalObject
    });
    return source;
}

function initializerIdentifier(content: string): Identifier {
    return sourceWithIntactGlobals(bundlePath, content)
        .getVariableDeclarationOrThrow('value')
        .getInitializerOrThrow()
        .asKindOrThrow(SyntaxKind.Identifier);
}

suite('global object', function () {
    for (
        const [ name, filePath, key, expected ] of [
            [ 'a built-in global of the bundle', bundlePath, 'Symbol', symbolValue ],
            [ 'a built-in global of a package', packagePath, 'Symbol', symbolValue ],
            [ 'a missing global of the bundle', bundlePath, 'missing', undefined ],
            [ 'a missing global of a package', packagePath, 'missing', evaluated(undefined) ],
            [ 'a declared global of a package', packagePath, 'declaredThing', undefined ],
            [ 'the host process of a package', packagePath, 'process', undefined ]
        ] as const
    ) {
        test(`reads ${name}`, function () {
            assert.deepStrictEqual(globalMemberValue(key, sourceWithIntactGlobals(filePath, 'export {};')), expected);
        });
    }

    for (
        const [ content, expected ] of [
            [ 'const value = Symbol;', symbolValue ],
            [ 'const value = globalThis;', registeredGlobalObject ],
            [ 'const value = unknownGlobal;', undefined ],
            [ 'const globalThis = {};\nconst value = globalThis;\nexport {};', undefined ]
        ] as const
    ) {
        test(`resolves the global in ${content}`, function () {
            assert.deepStrictEqual(globalValue(initializerIdentifier(content)), expected);
        });
    }
});
