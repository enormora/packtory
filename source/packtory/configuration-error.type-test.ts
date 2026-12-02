import { expect, test } from 'tstyche';
import type { validateConfiguration, validateConfigurationWithoutRegistry } from '../configuration/validation.ts';
import type { configurationError, ConfigurationError } from './operation-failures.ts';
import type { CheckError } from './resolved-package.ts';

type ValidationFailure = Extract<ReturnType<typeof validateConfiguration>, { readonly isErr: true; }>;
type RegistrylessValidationFailure = Extract<
    ReturnType<typeof validateConfigurationWithoutRegistry>,
    { readonly isErr: true; }
>;

test('configuration failures identify at least one issue', function () {
    expect<ValidationFailure['error']>().type.not.toBeAssignableFrom<readonly []>();
    expect<RegistrylessValidationFailure['error']>().type.not.toBeAssignableFrom<readonly []>();
    expect<Parameters<typeof configurationError>[0]>().type.not.toBeAssignableFrom<readonly []>();
    expect<ConfigurationError['issues'][0]>().type.toBe<string>();
});

test('package check failures identify at least one issue', function () {
    expect<CheckError['issues']>().type.not.toBeAssignableFrom<readonly []>();
    expect<CheckError['issues'][0]>().type.toBe<string>();
});
