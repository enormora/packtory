import type { Except } from 'type-fest';
import { command as createLibraryCommand, subcommands as createLibraryCommandGroup } from 'cmd-ts';

type CommandArguments = Readonly<Parameters<typeof createLibraryCommand>[0]['args']>;
type CommandValues<Arguments extends CommandArguments> = Readonly<
    Parameters<
        ReturnType<typeof createLibraryCommand<Arguments, never>>['handler']
    >[0]
>;

type NamedCommand<Name extends string> = { readonly name: Name; };

type CommandConfiguration<
    Name extends string,
    Arguments extends CommandArguments,
    Handler extends (values: CommandValues<Arguments>) => unknown
> =
    NamedCommand<Name> &
    Readonly<Except<Parameters<typeof createLibraryCommand<Arguments, Handler>>[0], 'args' | 'name'>> &
    {
        readonly arguments: Arguments;
    };

type CommandGroup = Readonly<Parameters<typeof createLibraryCommandGroup>[0]['cmds']>;
type CommandGroupOptions<Commands extends CommandGroup> = Readonly<
    Except<Parameters<typeof createLibraryCommandGroup<Commands>>[0], 'cmds' | 'name'>
>;
type CommandsNamedByKey<Commands extends CommandGroup> = {
    readonly [Key in keyof Commands]: Commands[Key] & NamedCommand<Key & string>;
};
type CommandGroupConfiguration<Name extends string, Commands extends CommandGroup> =
    CommandGroupOptions<Commands> &
    NamedCommand<Name> &
    {
        readonly commands: CommandsNamedByKey<Commands>;
    };

export function defineCommand<
    const Name extends string,
    Arguments extends CommandArguments,
    Handler extends (values: CommandValues<Arguments>) => unknown
>(
    configuration: CommandConfiguration<Name, Arguments, Handler>
): NamedCommand<Name> & ReturnType<typeof createLibraryCommand<Arguments, Handler>> {
    const { arguments: commandArguments, name, ...options } = configuration;
    return Object.assign(createLibraryCommand({ ...options, name, args: commandArguments }), { name });
}

export function defineCommandGroup<const Name extends string, Commands extends CommandGroup>(
    configuration: CommandGroupConfiguration<Name, Commands>
): NamedCommand<Name> & ReturnType<typeof createLibraryCommandGroup<Commands>> {
    const { commands, name, ...options } = configuration;
    return Object.assign(createLibraryCommandGroup({ ...options, name, cmds: commands }), { name });
}
