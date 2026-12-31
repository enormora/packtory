import assert from 'node:assert';
import { suite, test } from 'mocha';
import { formatGitHubRepositoryName, parseGitHubRepositoryParts } from './github-repository.ts';

suite('GitHub repository', function () {
    for (
        const [ description, repository ] of [
            [ 'an address', 'https://github.com/Enormora/Packtory' ],
            [ 'a git address', 'git+https://github.com/enormora/packtory.git' ],
            [ 'a shorthand', 'enormora/packtory' ],
            [ 'a record', { type: 'git', url: 'git@github.com:enormora/packtory.git' } ]
        ] as const
    ) {
        test(`reads owner and repository from ${description}`, function () {
            assert.deepStrictEqual(parseGitHubRepositoryParts({ repository }), {
                owner: 'enormora',
                repository: 'packtory'
            });
        });
    }

    for (
        const [ description, repository ] of [
            [ 'a missing repository', undefined ],
            [ 'another host', 'https://gitlab.com/enormora/packtory' ],
            [ 'an owner without a repository', 'https://github.com/enormora' ],
            [ 'a page below the repository', 'https://github.com/enormora/packtory/issues' ]
        ] as const
    ) {
        test(`rejects ${description}`, function () {
            assert.throws(function () {
                parseGitHubRepositoryParts({ repository });
            }, /^Error: package\.json repository must point to a GitHub repository$/u);
        });
    }

    test('joins owner and repository to a name', function () {
        assert.strictEqual(formatGitHubRepositoryName({ repository: 'enormora/packtory' }), 'enormora/packtory');
    });
});
