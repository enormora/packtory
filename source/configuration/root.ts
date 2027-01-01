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

const scriptRootFields = { javaScript: nonEmptyStringSchema, declarationFile: z.optional(nonEmptyStringSchema) };
export const scriptRootSchema = z.strictObject(scriptRootFields);
const jsonRootPathSchema = z.templateLiteral([ z.string(), '.json' ]);
const rootVariants = z.union([
    scriptRootSchema,
    z.strictObject({ json: jsonRootPathSchema }),
    z.strictObject({ declarationFile: declarationRootPathSchema })
]);
export const rootSchema: z.ZodMiniType<Root> = z.readonly(rootVariants);

export type Root = DeclarationRoot<DeclarationCompanionPath> | JsonRoot<JsonRootPath> | ScriptRoot<string, string>;
