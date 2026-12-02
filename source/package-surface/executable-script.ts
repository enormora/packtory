import type { RootFileDescription } from './package-shape.ts';

type ScriptFile = NonNullable<RootFileDescription['javaScript']>;

export type ShebangScript = ScriptFile & { readonly content: `#!${string}`; };

export function hasShebang(file: ScriptFile | undefined): file is ShebangScript {
    return file?.content.startsWith('#!') === true;
}
