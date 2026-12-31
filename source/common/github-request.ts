import type { Endpoints } from '@octokit/types';

type RequestedRoute =
    'DELETE /repos/{owner}/{repo}/actions/runs/{run_id}' |
    'DELETE /repos/{owner}/{repo}/git/refs/{ref}' |
    'GET /repos/{owner}/{repo}/actions/runs' |
    'GET /repos/{owner}/{repo}/actions/runs/{run_id}' |
    'GET /repos/{owner}/{repo}/actions/runs/{run_id}/jobs' |
    'GET /repos/{owner}/{repo}/actions/workflows' |
    'GET /repos/{owner}/{repo}/actions/workflows/{workflow_id}' |
    'GET /repos/{owner}/{repo}/actions/workflows/{workflow_id}/runs' |
    'GET /repos/{owner}/{repo}/branches/{branch}' |
    'GET /repos/{owner}/{repo}/commits/{ref}' |
    'GET /repos/{owner}/{repo}/git/ref/{ref}' |
    'GET /repos/{owner}/{repo}/git/tags/{tag_sha}' |
    'GET /repos/{owner}/{repo}/pulls' |
    'GET /repos/{owner}/{repo}/pulls/{pull_number}' |
    'GET /repos/{owner}/{repo}/releases/tags/{tag}' |
    'PATCH /repos/{owner}/{repo}/git/refs/{ref}' |
    'PATCH /repos/{owner}/{repo}/pulls/{pull_number}' |
    'POST /repos/{owner}/{repo}/actions/runs/{run_id}/cancel' |
    'POST /repos/{owner}/{repo}/actions/workflows/{workflow_id}/dispatches' |
    'POST /repos/{owner}/{repo}/git/refs' |
    'POST /repos/{owner}/{repo}/git/tags' |
    'POST /repos/{owner}/{repo}/pulls' |
    'POST /repos/{owner}/{repo}/releases' |
    'POST /repos/{owner}/{repo}/statuses/{sha}' |
    'PUT /repos/{owner}/{repo}/issues/{issue_number}/labels';

type PaginatedRoute =
    'GET /repos/{owner}/{repo}/commits/{commit_sha}/pulls' |
    'GET /repos/{owner}/{repo}/issues/{issue_number}/timeline' |
    'GET /repos/{owner}/{repo}/pulls' |
    'GET /repos/{owner}/{repo}/pulls/{pull_number}/files';

type GitHubEndpointRequest = <Route extends RequestedRoute>(
    route: Route,
    parameters: Readonly<Endpoints[Route]['parameters']>
) => Promise<Endpoints[Route]['response']>;

type GitHubPageRequest = <Route extends PaginatedRoute>(
    route: Route,
    parameters: Readonly<Endpoints[Route]['parameters']>
) => Promise<Endpoints[Route]['response']['data']>;

export type GitHubEndpoints = { readonly request: GitHubEndpointRequest; };

export type PaginatedGitHubEndpoints = GitHubEndpoints & { readonly paginate: GitHubPageRequest; };

const requestFieldNames = {
    repository: 'repo',
    reference: 'ref',
    hash: 'sha',
    baseAddress: 'baseUrl',
    expectedHeadObjectIdentifier: 'expectedHeadOid'
} as const;

type FieldName<Key> = Key extends keyof typeof requestFieldNames ? typeof requestFieldNames[Key] : Key;

type GitHubRequest<Input> = {
    readonly [Key in keyof Input as FieldName<Key>]: Input[Key] extends readonly (infer Element)[] ? Element[]
        : Input[Key];
};

function isRequestFieldName(key: string): key is keyof typeof requestFieldNames {
    return Object.hasOwn(requestFieldNames, key);
}

export function toGitHubRequest<const Input extends Record<string, unknown>>(input: Input): GitHubRequest<Input>;
export function toGitHubRequest(input: Readonly<Record<string, unknown>>): Record<string, unknown> {
    return Object.fromEntries(
        Object.entries(input).map(function ([ key, value ]): readonly [string, unknown] {
            return [
                isRequestFieldName(key) ? requestFieldNames[key] : key,
                Array.isArray(value) ? Array.from(value) : value
            ];
        })
    );
}
