import {
    createNodeEngineCompatibilityRule,
    type NodeEngineCompatibilityDependencies,
    type NodeEngineCompatibilityRule
} from './node-engine-compatibility.ts';
import { checkUnexposedExecutables } from './no-unexposed-executables.ts';
import { checkRuleSchemas } from './rule-schemas.ts';
import {
    createTypeScriptIntegrityRule,
    type TypeScriptIntegrityDependencies,
    type TypeScriptIntegrityRule
} from './type-script-integrity.ts';

export type PublishedCheckRuleDependencies = NodeEngineCompatibilityDependencies & TypeScriptIntegrityDependencies;

export type PublishedRules = {
    readonly typeScriptIntegrity: TypeScriptIntegrityRule;
    readonly noUnexposedExecutables: typeof checkRuleSchemas['noUnexposedExecutables'] & {
        readonly run: typeof checkUnexposedExecutables;
    };
    readonly nodeEngineCompatibility: NodeEngineCompatibilityRule;
};

export function createPublishedRules(dependencies: PublishedCheckRuleDependencies): PublishedRules {
    return {
        typeScriptIntegrity: createTypeScriptIntegrityRule(dependencies),
        noUnexposedExecutables: { ...checkRuleSchemas.noUnexposedExecutables, run: checkUnexposedExecutables },
        nodeEngineCompatibility: createNodeEngineCompatibilityRule(dependencies)
    };
}
