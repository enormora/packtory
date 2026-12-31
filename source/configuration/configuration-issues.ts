import { isNonEmpty } from '../common/non-empty.ts';

export type ConfigurationIssues = readonly [string, ...(readonly string[])];

export const hasConfigurationIssues: (issues: readonly string[]) => issues is ConfigurationIssues = isNonEmpty;

export function prependConfigurationIssues(
    prefix: readonly string[],
    issues: ConfigurationIssues
): ConfigurationIssues {
    const [ first ] = prefix;
    return first === undefined ? issues : [ first, ...prefix.slice(1), ...issues ];
}
