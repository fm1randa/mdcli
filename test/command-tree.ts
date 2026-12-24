import type { Command } from 'commander';

export interface LeafCommand {
  /** The names from the program down, e.g. ['auth', 'doctor']. */
  path: string[];
  command: Command;
}

/** Every registered command with no subcommand of its own, read from the real commander tree. */
export function leafCommands(parent: Command, prefix: readonly string[] = []): LeafCommand[] {
  return parent.commands.flatMap((command) => {
    const path = [...prefix, command.name()];
    return command.commands.length === 0 ? [{ path, command }] : leafCommands(command, path);
  });
}
