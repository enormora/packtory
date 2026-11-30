import type { Except } from 'type-fest';
import type { LinkedBundle, LinkedBundleResource, LinkedDiscoveredResource } from '../linker/linked-bundle.ts';
import type { AnalyzedBundle, EliminationInput } from '../dead-code-eliminator/analyzed-bundle.ts';
import { prepareEliminationInput } from '../dead-code-eliminator/elimination-input.ts';
import { assertDefined } from './deep-subset-assertion.ts';
import { createTestEliminator } from './eliminator-fixtures.ts';
import { bundleResource, linkedBundle } from './bundle-fixtures.ts';

export function inputForBundle(bundle: LinkedBundle): EliminationInput {
    return prepareEliminationInput(bundle, new Set(), undefined);
}

export function inputs(
    ...bundles: readonly LinkedBundle[]
): readonly EliminationInput[] {
    return bundles.map(inputForBundle);
}

export function inputWithSubstitutionPublicModules(
    bundle: LinkedBundle,
    substitutionPublicModuleInputFilePaths: ReadonlySet<string>
): readonly EliminationInput[] {
    return [ prepareEliminationInput(bundle, substitutionPublicModuleInputFilePaths, undefined) ];
}

export function inputWithoutTransformations(bundle: LinkedBundle): readonly EliminationInput[] {
    return [ prepareEliminationInput(bundle, new Set(), { enabled: false }) ];
}

type CodeFileSpecification<TExtra extends LinkedBundleResource> = {
    readonly name: string;
    readonly inputFilePath: string;
    readonly targetFilePath: string;
    readonly content: string;
    readonly extraResources?: readonly TExtra[];
};

export type CodeFileBundle<TExtra = never> = Except<LinkedBundle, 'contents'> & {
    readonly contents: readonly [LinkedDiscoveredResource, ...(readonly TExtra[])];
};

function producerTargetFilePath(specifier: string): string {
    return specifier === 'producer' ? 'index.js' : specifier.replace(/^producer\//u, '');
}

function withLinkedProducerReferences(
    bundleName: string,
    resource: LinkedDiscoveredResource
): LinkedDiscoveredResource {
    if (bundleName !== 'consumer') {
        return resource;
    }
    return {
        ...resource,
        moduleReferences: resource.moduleReferences.map(function (reference) {
            return reference.type === 'external-package' && reference.packageName === 'producer'
                ? {
                    type: 'linked-code',
                    packageName: 'producer',
                    sourceSpecifier: reference.sourceSpecifier,
                    emittedSpecifier: reference.emittedSpecifier,
                    targetFilePath: producerTargetFilePath(reference.emittedSpecifier)
                }
                : reference;
        })
    };
}

export function bundleForCodeFile<TExtra extends LinkedBundleResource = never>(
    input: CodeFileSpecification<TExtra>
): CodeFileBundle<TExtra> {
    const root = {
        javaScript: {
            content: input.content,
            isExecutable: false,
            inputFilePath: input.inputFilePath,
            targetFilePath: input.targetFilePath
        }
    } as const;
    const codeResource = withLinkedProducerReferences(input.name, {
        ...bundleResource(input.inputFilePath, { content: input.content, targetFilePath: input.targetFilePath }),
        isSubstituted: false
    });
    return {
        ...linkedBundle({
            name: input.name,
            roots: { main: root },
            surface: { mode: 'implicit', defaultModuleRoot: 'main' }
        }),
        contents: [ codeResource, ...input.extraResources ?? [] ]
    };
}

export function collectTargetPaths(analyzed: AnalyzedBundle | undefined): readonly string[] {
    assertDefined(analyzed);
    return analyzed.contents.map(function (resource) {
        return resource.fileDescription.targetFilePath;
    });
}

export const indexTypeScriptContent = [ 'function dead() { return 1; }', 'export function live() { return 2; }' ].join(
    '\n'
);

export function indexTypeScriptBundle(extraResources: readonly LinkedBundleResource[] = []): LinkedBundle {
    return bundleForCodeFile({
        name: 'package',
        inputFilePath: '/source/index.ts',
        targetFilePath: 'index.ts',
        content: indexTypeScriptContent,
        extraResources
    });
}

export function producerBundleWith(helpersContent: string): LinkedBundle {
    const producerHelpers = {
        ...bundleResource('/producer/helpers.ts', { content: helpersContent, targetFilePath: 'helpers.ts' }),
        isSubstituted: false
    };
    return linkedBundle({
        name: 'producer',
        contents: [ producerHelpers ],
        roots: {
            main: {
                javaScript: {
                    content: '',
                    isExecutable: false,
                    inputFilePath: '/producer/index.js',
                    targetFilePath: 'index.js'
                }
            }
        },
        surface: { mode: 'implicit', defaultModuleRoot: 'main' }
    });
}

export function consumerBundleWith(content: string): LinkedBundle {
    return bundleForCodeFile({
        name: 'consumer',
        inputFilePath: '/consumer/index.ts',
        targetFilePath: 'index.ts',
        content
    });
}

export function moduleEliminationInputs(
    content: string,
    modules: Readonly<Record<string, string>>
): readonly EliminationInput[] {
    const bundle = bundleForCodeFile({
        name: 'package',
        inputFilePath: '/source/index.js',
        targetFilePath: 'index.js',
        content,
        extraResources: Object.entries(modules).map(function ([ targetFilePath, moduleContent ]) {
            return {
                ...bundleResource(`/source/${targetFilePath}`, { content: moduleContent, targetFilePath }),
                isSubstituted: false
            };
        })
    });
    return inputs({
        ...bundle,
        contents: bundle.contents.map(function (resource) {
            return {
                ...resource,
                directDependencies: new Set(resource.moduleReferences.flatMap(function (reference) {
                    return reference.type === 'local-code' ? reference.targetFilePath : [];
                }))
            };
        })
    });
}

export async function eliminateCodeModules(
    content: string,
    modules: Readonly<Record<string, string>>
): Promise<ReadonlyMap<string, string>> {
    const [ result ] = await createTestEliminator().eliminate(moduleEliminationInputs(content, modules));
    assertDefined(result);
    return new Map(result.contents.map(function (resource) {
        return [ resource.fileDescription.targetFilePath, resource.fileDescription.content ];
    }));
}

export async function eliminateEntryModule(content: string): Promise<string> {
    const modules = await eliminateCodeModules(content, {});
    const emitted = modules.get('index.js');
    assertDefined(emitted);
    return emitted;
}
