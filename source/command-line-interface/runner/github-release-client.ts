import {
    resolveGitHubResponse,
    resolveOptionalGitHubResponse
} from './github-application-programming-interface-request.ts';
import {
    createGitHubReleaseRequests,
    type GitHubReleaseClientDependencies,
    type GitReferenceResponse
} from './github-release-requests.ts';

type GitHubReleaseRequest = {
    readonly body: string;
    readonly name: string;
    readonly tagName: string;
};
type GitHubTagRequest = {
    readonly message: string;
    readonly tagName: string;
    readonly targetHead: string;
};

export type GitHubReleaseClient = {
    readonly createReleaseIfMissing: (request: GitHubReleaseRequest) => Promise<'created' | 'existing'>;
    readonly ensureAnnotatedTag: (request: GitHubTagRequest) => Promise<'created' | 'existing'>;
};

const missingGitHubResourceStatusCode = 404;

function assertTagTarget(tagName: string, actual: string, expected: string): void {
    if (actual === expected) {
        return;
    }
    throw new Error(`Tag "${tagName}" already exists at ${actual}, expected ${expected}`);
}

function readProperty(value: unknown, property: string): unknown {
    return Reflect.get(new Object(value), property);
}

function readStringProperty(value: unknown, property: string): string | undefined {
    const propertyValue = readProperty(value, property);
    return typeof propertyValue === 'string' && propertyValue.length > 0 ? propertyValue : undefined;
}

function readCreatedTagHash(response: unknown): string {
    const data = readProperty(response, 'data');
    const hash = readStringProperty(data, 'sha');
    if (hash !== undefined) {
        return hash;
    }
    throw new Error('GitHub tag object response did not include a sha');
}

export function createGitHubReleaseClient(dependencies: GitHubReleaseClientDependencies): GitHubReleaseClient {
    const requests = createGitHubReleaseRequests(dependencies);

    async function readTagTarget(reference: GitReferenceResponse): Promise<string> {
        if (reference.object.type === 'commit') {
            return reference.object.sha;
        }
        const response = await resolveGitHubResponse(requests.getTagObject(reference.object.sha));
        return response.data.object.sha;
    }

    async function readTagReference(tagName: string): Promise<GitReferenceResponse | undefined> {
        const response = await resolveOptionalGitHubResponse(
            requests.getTagReference(tagName),
            missingGitHubResourceStatusCode
        );
        return response?.data;
    }

    return {
        async createReleaseIfMissing(request) {
            const existing = await resolveOptionalGitHubResponse(
                requests.getReleaseByTag(request.tagName),
                missingGitHubResourceStatusCode
            );
            if (existing !== undefined) {
                return 'existing';
            }
            const created = await resolveOptionalGitHubResponse(
                requests.createRelease({ tag_name: request.tagName, name: request.name, body: request.body }),
                missingGitHubResourceStatusCode
            );
            if (created === undefined) {
                throw new Error(`GitHub release for tag "${request.tagName}" could not be created`);
            }
            return 'created';
        },

        async ensureAnnotatedTag(request) {
            const existing = await readTagReference(request.tagName);
            if (existing !== undefined) {
                assertTagTarget(request.tagName, await readTagTarget(existing), request.targetHead);
                return 'existing';
            }
            const tag = await resolveGitHubResponse(
                requests.createTagObject({
                    tag: request.tagName,
                    message: request.message,
                    object: request.targetHead
                })
            );
            await resolveGitHubResponse(requests.createTagReference(request.tagName, readCreatedTagHash(tag)));
            return 'created';
        }
    };
}
