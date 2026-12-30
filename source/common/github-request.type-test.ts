import { expect, test } from 'tstyche';
import type { GitHubEndpoints } from './github-request.ts';

declare const endpoints: GitHubEndpoints;

test('a request accepts the parameters of its endpoint', function () {
    expect(endpoints.request).type.toBeCallableWith('GET /repos/{owner}/{repo}/branches/{branch}', {
        owner: 'owner',
        repo: 'repository',
        branch: 'main'
    });
});

test('a request rejects parameters of another endpoint', function () {
    expect(endpoints.request).type.not.toBeCallableWith('GET /repos/{owner}/{repo}/branches/{branch}', {
        owner: 'owner',
        repo: 'repository',
        pull_number: 1
    });
});
