import { z } from 'zod/mini';
import {
    isDeclarationCompanionFilePath,
    type DeclarationCompanionPath
} from '../common/declaration-companion-paths.ts';
import type { DeclarationRoot, JsonRoot, ScriptRoot } from '../common/package-root.ts';
import { nonEmptyStringSchema } from './base-validations.ts';

export type JsonRootPath = `${string}.json`;

const declarationRootPathSchema = z.pipe(
    z.string(),
    z.custom<DeclarationCompanionPath>(isDeclarationCompanionFilePath, { abort: false })
);

export const rootSchema: z.ZodMiniType<Root> = z.readonly(z.union([
    z.strictObject({ javaScript: nonEmptyStringSchema, declarationFile: z.optional(nonEmptyStringSchema) }),
    z.strictObject({ json: z.templateLiteral([ z.string(), '.json' ]) }),
    z.strictObject({ declarationFile: declarationRootPathSchema })
]));

export type Root = DeclarationRoot<DeclarationCompanionPath> | JsonRoot<JsonRootPath> | ScriptRoot<string, string>;
