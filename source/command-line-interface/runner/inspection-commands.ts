import type { Except, UnionToIntersection } from 'type-fest';
import { flag, positional, string } from 'cmd-ts';
import { defineCommand, defineCommandGroup } from '../command-definition.ts';
import { runPackageDependenciesHandler } from './package-dependencies-handler.ts';
import { runPackageFilesHandler, type PackageFilesHandlerDependencies } from './package-files-handler.ts';
import { runPackageSideEffectsHandler } from './package-side-effects-handler.ts';
import { runPackageSymbolsHandler } from './package-symbols-handler.ts';
import { runReleaseDiffHandler } from './release-diff-handler.ts';

type InspectionHandlers = readonly [
    typeof runPackageDependenciesHandler,
    typeof runPackageFilesHandler,
    typeof runPackageSideEffectsHandler,
    typeof runPackageSymbolsHandler,
    typeof runReleaseDiffHandler
];

type InspectionPacktory = UnionToIntersection<Parameters<InspectionHandlers[number]>[0]['packtory']>;

type InspectionCommandsDependencies = Except<PackageFilesHandlerDependencies, 'flags' | 'packtory'> & {
    readonly packtory: InspectionPacktory;
    readonly getTraceEnabled: () => boolean;
    readonly recordExitCode: (exitCode: number) => void;
    readonly pageOutput: (content: string) => Promise<void>;
};
type PackageInspectionInput = InspectionCommandsDependencies & Pick<PackageFilesHandlerDependencies, 'flags'>;
type PackageArguments = { readonly packageName: ReturnType<typeof positional<typeof string>>; };
type PackageValues = { readonly packageName: string; };
type PackageCommandName = 'dependencies' | 'files' | 'side-effects' | 'symbols';
type PackageCommand<Name extends PackageCommandName> = Readonly<
    ReturnType<typeof defineCommand<Name, PackageArguments, (values: PackageValues) => Promise<void>>>
>;
type ChangesArguments = PackageArguments & { readonly filesOnly: ReturnType<typeof flag>; };
type ChangesValues = PackageValues & { readonly filesOnly: boolean; };
type ChangesCommand = Readonly<
    ReturnType<typeof defineCommand<'changes', ChangesArguments, (values: ChangesValues) => Promise<void>>>
>;
type InspectionCommands = { readonly [Name in PackageCommandName]: PackageCommand<Name>; } & {
    readonly changes: ChangesCommand;
};

export function createInspectionCommands(
    dependencies: InspectionCommandsDependencies
): ReturnType<typeof defineCommandGroup<'inspect', InspectionCommands>> {
    function packageInspectionCommand<const Name extends PackageCommandName>(
        name: Name,
        description: string,
        inspect: (input: PackageInspectionInput) => Promise<number>
    ): PackageCommand<Name> {
        return defineCommand({
            name,
            description,
            arguments: { packageName: positional({ type: string, displayName: 'package' }) },
            async handler({ packageName }) {
                dependencies.recordExitCode(
                    await inspect({
                        ...dependencies,
                        flags: { packageName, trace: dependencies.getTraceEnabled() }
                    })
                );
            }
        });
    }
    return defineCommandGroup({
        name: 'inspect',
        commands: {
            dependencies: packageInspectionCommand(
                'dependencies',
                'Prints why final manifest dependencies are emitted for one package.',
                runPackageDependenciesHandler
            ),
            files: packageInspectionCommand(
                'files',
                'Prints source discovery chains for retained files in one package.',
                runPackageFilesHandler
            ),
            'side-effects': packageInspectionCommand(
                'side-effects',
                'Prints why package.json sideEffects is false, listed, or omitted.',
                runPackageSideEffectsHandler
            ),
            symbols: packageInspectionCommand(
                'symbols',
                'Prints why top-level symbols are kept or removed in one package.',
                runPackageSymbolsHandler
            ),
            changes: defineCommand({
                name: 'changes',
                description: 'Compares one package with its latest published tarball.',
                arguments: {
                    packageName: positional({ type: string, displayName: 'package' }),
                    filesOnly: flag({ long: 'files-only' })
                },
                async handler({ packageName, filesOnly }) {
                    dependencies.recordExitCode(
                        await runReleaseDiffHandler({
                            ...dependencies,
                            flags: { filesOnly, packageName }
                        })
                    );
                }
            })
        }
    });
}
