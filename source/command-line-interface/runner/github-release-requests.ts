import { Octokit } from '@octokit/core';
import { toGitHubRequest, type GitHubEndpoints } from '../../common/github-request.ts';
import {
    createGitHubJavaScriptObjectNotationRequestHeaders
} from './github-application-programming-interface-request.ts';

export type GitHubReleaseClientDependencies = {
    readonly fetch: typeof globalThis.fetch;
    readonly owner: string;
    readonly repository: string;
    readonly token: string;
};
export type GitReferenceResponse = {
    readonly object: {
        readonly sha: string;
        readonly type: string;
    };
};
type GitHubResponse<Data> = Promise<{ readonly data: Data; }>;
type TagObject = { readonly message: string; readonly object: string; readonly tag: string; };
type ReleaseText = { readonly tag_name: string; readonly name: string; readonly body: string; };

type GitHubReleaseRequests = {
    readonly createRelease: (release: ReleaseText) => Promise<unknown>;
    readonly createTagObject: (tag: TagObject) => Promise<unknown>;
    readonly createTagReference: (tagName: string, hash: string) => Promise<unknown>;
    readonly getReleaseByTag: (tagName: string) => Promise<unknown>;
    readonly getTagObject: (tagHash: string) => GitHubResponse<{ readonly object: { readonly sha: string; }; }>;
    readonly getTagReference: (tagName: string) => GitHubResponse<GitReferenceResponse>;
};

export function createGitHubReleaseRequests(dependencies: GitHubReleaseClientDependencies): GitHubReleaseRequests {
    const octokit: GitHubEndpoints = new Octokit({
        request: {
            fetch: dependencies.fetch
        }
    });
    const repositoryRequest = toGitHubRequest({
        headers: createGitHubJavaScriptObjectNotationRequestHeaders(dependencies.token, 'packtory'),
        owner: dependencies.owner,
        repository: dependencies.repository
    });

    return {
        async createRelease(release) {
            return octokit.request('POST /repos/{owner}/{repo}/releases', { ...repositoryRequest, ...release });
        },

        async createTagObject(tag) {
            return octokit.request('POST /repos/{owner}/{repo}/git/tags', {
                ...repositoryRequest,
                tag: tag.tag,
                message: tag.message,
                object: tag.object,
                type: 'commit'
            });
        },

        async createTagReference(tagName, hash) {
            return octokit.request('POST /repos/{owner}/{repo}/git/refs', {
                ...repositoryRequest,
                ref: `refs/tags/${tagName}`,
                sha: hash
            });
        },

        async getReleaseByTag(tagName) {
            return octokit.request('GET /repos/{owner}/{repo}/releases/tags/{tag}', {
                ...repositoryRequest,
                tag: tagName
            });
        },

        async getTagObject(tagHash) {
            return octokit.request('GET /repos/{owner}/{repo}/git/tags/{tag_sha}', {
                ...repositoryRequest,
                tag_sha: tagHash
            });
        },

        async getTagReference(tagName) {
            return octokit.request('GET /repos/{owner}/{repo}/git/ref/{ref}', {
                ...repositoryRequest,
                ref: `tags/${tagName}`
            });
        }
    };
}
