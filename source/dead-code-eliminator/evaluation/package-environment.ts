import type { SourceFile } from 'ts-morph';
import type { RuntimeModuleResolver } from '../runtime-module-resolution.ts';
import type { EvaluationEnvironment } from './evaluation-environment.ts';
import { loadTimeStatementOf } from './load-time-statement.ts';
import { createPackageState } from './package-initialization.ts';
import { createPackageModules } from './package-module.ts';
import { createPackageStateTrust } from './package-state-trust.ts';
import { createStatementCleanliness } from './statement-cleanliness.ts';
import { globalObjectWriters } from './global-object-trust.ts';

export type PackageEnvironment = Pick<
    EvaluationEnvironment,
    'globalObject' | 'optimisticPackageStateTrust' | 'packageModule' | 'packageStateTrust'
>;

export function createPackageEnvironment(
    sources: readonly SourceFile[],
    resolveModule: RuntimeModuleResolver
): PackageEnvironment {
    const packages = createPackageModules(createPackageState(sources, resolveModule));
    const trust = createPackageStateTrust(sources, resolveModule, createStatementCleanliness(), function () {
        return globalObjectWriters(sources, packages.globalObject);
    });
    return {
        packageModule: packages.moduleOf,
        globalObject: { value: packages.globalObject },
        packageStateTrust(expression) {
            return function (allocation) {
                const root = packages.rootOf(allocation);
                if (root === undefined) {
                    return false;
                }
                const statement = loadTimeStatementOf(expression);
                return statement !== undefined && trust.trustsAt(root, statement);
            };
        },
        optimisticPackageStateTrust(allocation) {
            const root = packages.rootOf(allocation);
            return root !== undefined && trust.consumersKeepShape(root);
        }
    };
}
