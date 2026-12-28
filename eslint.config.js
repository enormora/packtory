import fileSystem from 'node:fs/promises';
import { baseConfig as baseConfiguration } from '@enormora/eslint-config-base';
import {
    mochaNodeAssertConfig as mochaNodeAssertConfiguration,
    testSupportConfig as testSupportConfiguration
} from '@enormora/eslint-config-mocha-node-assert';
import { typescriptConfig as typescriptConfiguration } from '@enormora/eslint-config-typescript';
import {
    nodeConfig as nodeConfiguration,
    nodeConfigFileConfig as nodeConfigurationFileConfiguration,
    nodeEntryPointFileConfig as nodeEntryPointFileConfiguration
} from '@enormora/eslint-config-node';

const packageManifestSchema = JSON.parse(
    await fileSystem.readFile(new URL('./schemas/package-manifest.schema.json', import.meta.url), { encoding: 'utf8' })
);

export default [
    {
        ignores: [ 'target/**/*', 'integration-tests/fixtures/**/*' ]
    },
    ...baseConfiguration,
    {
        ...nodeConfiguration,
        files: [ '**/*.{js,cjs,mjs,ts,cts,mts}' ]
    },
    {
        ...typescriptConfiguration,
        files: [ '**/*.ts' ],
        rules: {
            ...typescriptConfiguration.rules,
            // Re-enable when ts-morph mixin inheritance is supported: https://github.com/typescript-eslint/typescript-eslint/issues/13214
            '@typescript-eslint/no-unsafe-class-instance-assignment': 'off'
        }
    },
    {
        ...mochaNodeAssertConfiguration,
        files: [ '**/*.test.ts', '**/*.property.ts', 'integration-tests/**/*.ts' ]
    },
    {
        ...testSupportConfiguration,
        files: [ 'source/test-libraries/**/*.ts', '**/*test-support.ts' ]
    },
    {
        ...nodeConfigurationFileConfiguration,
        files: [
            'dependency-cruiser.config.js',
            'eslint.config.js',
            'packtory.config.js'
        ]
    },
    {
        ...nodeEntryPointFileConfiguration,
        files: [
            'source/packages/**/*.entry-point.ts',
            'source/bundle-emitter/registry/registry.entry-point.ts',
            'source/checks/checks.entry-point.ts',
            'source/command-line-interface/command-line-runtime.entry-point.ts',
            'source/packtory/published-artifact/published-artifact.entry-point.ts',
            'source/packtory/package-processing/package-processing.entry-point.ts',
            'source/packtory/packtory-runtime.entry-point.ts',
            'benchmarks/command-line-interface-event-loop-probe.ts'
        ]
    },
    {
        files: [ 'package.json' ],
        rules: {
            'json-schema-validator/no-invalid': [
                'error',
                {
                    schemas: [
                        {
                            fileMatch: [ 'package.json' ],
                            schema: packageManifestSchema
                        }
                    ],
                    useSchemastoreCatalog: false
                }
            ]
        }
    }
];
