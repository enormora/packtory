import {
    declarationCompanionCandidates,
    sourceDeclarationCandidates
} from '../../common/declaration-companion-paths.ts';
import type { CodeTargetMode } from '../liveness/runtime-code.ts';

function runtimeCandidates(targetPath: string): readonly string[] {
    return [
        targetPath,
        `${targetPath}.js`,
        `${targetPath}.jsx`,
        `${targetPath}.mjs`,
        `${targetPath}.cjs`,
        `${targetPath}.ts`,
        `${targetPath}.tsx`,
        `${targetPath}.mts`,
        `${targetPath}.cts`,
        `${targetPath}.json`,
        `${targetPath}.wasm`
    ];
}

export function declarationCandidates(targetPath: string): readonly string[] {
    return [
        targetPath,
        ...declarationCompanionCandidates(targetPath),
        ...sourceDeclarationCandidates(targetPath),
        `${targetPath}.d.ts`,
        `${targetPath}.d.mts`,
        `${targetPath}.d.cts`
    ];
}

export function candidatesFor(
    mode: CodeTargetMode,
    targetPath: string
): readonly string[] {
    return mode === 'runtime' ? runtimeCandidates(targetPath) : declarationCandidates(targetPath);
}
