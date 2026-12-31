import assert from 'node:assert';
import { suite, test } from 'mocha';
import { SyntaxKind } from 'ts-morph';
import { createPackageBundle } from '../../test-libraries/package-evaluation-fixtures.ts';
import { createProject } from '../../test-libraries/typescript-project.ts';
import { resolveProjectModule } from '../../test-libraries/project-module-resolver.ts';
import { isRecordResult, type Allocation } from './abstract-value.ts';
import { createPackageEnvironment, type PackageEnvironment } from './package-environment.ts';

type EnvironmentCase = {
    readonly environment: PackageEnvironment;
    readonly packageAllocation: Allocation;
    readonly topLevel: ReturnType<typeof createPackageBundle>;
};

function environmentCase(): EnvironmentCase {
    const source = createPackageBundle({
        analyzed: 'bundle',
        bundle: {
            'index.js': 'import { make } from "color-lib";\nconst value = make.method();\n' +
                'export function read() { return make.method(); }\n' +
                'export const readLater = function () { return make.method(); };\n' +
                'export const readArrow = () => make.method();'
        },
        dependency: { 'index.js': 'export const make = { method() { return 1; } };' },
        entry: 'index.js'
    });
    const environment = createPackageEnvironment([ source ], resolveProjectModule);
    const packageSource = source.getProject().getSourceFileOrThrow('/project/node_modules/color-lib/index.js');
    const binding = packageSource.getVariableDeclarationOrThrow('make');
    const value = environment.packageModule(packageSource).bindingValue(binding);
    assert.ok(value !== undefined && isRecordResult(value));
    return { environment, packageAllocation: value.value.allocation, topLevel: source };
}

suite('package environment', function () {
    test('loads no imported module while establishing the evaluation environment', function () {
        const source = createProject().createSourceFile('index.js', 'import "unneeded";');
        const lookups: string[] = [];
        createPackageEnvironment([ source ], function (specifier) {
            lookups.push(specifier);
            return undefined;
        });
        assert.deepStrictEqual(lookups, []);
    });

    test('trusts package state for a top-level expression only', function () {
        const { environment, packageAllocation, topLevel } = environmentCase();
        const calls = topLevel.getDescendantsOfKind(SyntaxKind.CallExpression);
        assert.deepStrictEqual(
            calls.map(function (call) {
                return environment.packageStateTrust(call)(packageAllocation);
            }),
            [ true, false, false, false ]
        );
    });

    test('does not trust an allocation outside an initialized package', function () {
        const { environment, topLevel } = environmentCase();
        const call = topLevel.getFirstDescendantByKindOrThrow(SyntaxKind.CallExpression);
        assert.deepStrictEqual(
            [ environment.packageStateTrust(call)({}), environment.optimisticPackageStateTrust({}) ],
            [ false, false ]
        );
    });

    test('optimistically trusts an initialized package whose imports keep their shape', function () {
        const { environment, packageAllocation } = environmentCase();
        assert.strictEqual(environment.optimisticPackageStateTrust(packageAllocation), true);
    });
});
