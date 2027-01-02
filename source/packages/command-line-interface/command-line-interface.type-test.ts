import { describe, expect, test } from 'tstyche';
import type { PacktoryConfiguration } from './command-line-interface.entry-point.ts';

describe('PacktoryConfiguration', function () {
    test('accepts named public and private entries alongside common source settings', function () {
        expect<PacktoryConfiguration>().type.toBeAssignableFrom<{
            readonly commonPackageSettings: {
                readonly sourcesFolder: 'dist';
                readonly mainPackageManifest: { readonly type: 'module'; };
            };
            readonly packages: readonly [{
                readonly name: 'tool';
                readonly publicEntries: {
                    readonly command: {
                        readonly source: { readonly javaScript: 'cli.js'; };
                        readonly binNames: readonly ['tool'];
                    };
                };
                readonly privateEntries: { readonly worker: { readonly javaScript: 'worker.js'; }; };
            }];
        }>();
    });

    test('accepts release pull request settings', function () {
        const configuration: PacktoryConfiguration = {
            packages: [
                {
                    name: 'package-a',
                    sourcesFolder: 'source',
                    mainPackageManifest: { type: 'module' },
                    roots: { main: { javaScript: 'index.js' } }
                }
            ],
            releasePullRequest: {
                automationAuthor: 'github-actions[bot]',
                body: 'Release body',
                branch: 'release/packtory',
                commitSubject: 'Release packages',
                defaultBranch: 'main',
                githubActionsContinuousIntegration: {
                    trigger: 'workflow-dispatch',
                    workflowFile: 'release.yml',
                    requiredStatusContexts: [ 'test' ],
                    deleteActionRequiredPullRequestRuns: false
                },
                label: 'release',
                title: 'Prepare release'
            }
        };

        expect(configuration).type.toBeAssignableTo<PacktoryConfiguration>();
    });

    test('exposes release pull request settings as a CLI config field', function () {
        expect<keyof PacktoryConfiguration>().type.toBe<
            'changelog' | 'checks' | 'commonPackageSettings' | 'packages' | 'registrySettings' | 'releasePullRequest'
        >();
    });
});
