export type ConfigurationIssues = readonly [string, ...(readonly string[])];

export function prependConfigurationIssues(
    prefix: readonly string[],
    issues: ConfigurationIssues
): ConfigurationIssues {
    const [ first ] = prefix;
    return first === undefined ? issues : [ first, ...prefix.slice(1), ...issues ];
}
