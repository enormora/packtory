import type { NonEmptyTuple } from 'type-fest';
import { z } from 'zod/mini';
import { nonEmptyStringSchema } from './base-validations.ts';

export type PackageExportKey = '.' | `./${string}`;

export const exportKeySchema = z.pipe(
    z.string(),
    z.custom<PackageExportKey, string>(function (value: string) {
        return value === '.' || value.startsWith('./');
    })
);

const moduleExposureSchema = z.readonly(
    z.strictObject({
        root: nonEmptyStringSchema,
        export: exportKeySchema
    })
);

const executableExposureSchema = z.readonly(
    z.strictObject({
        root: nonEmptyStringSchema,
        name: nonEmptyStringSchema
    })
);

const nonEmptyModuleExposuresSchema = z.readonly(z.tuple([ moduleExposureSchema ], moduleExposureSchema));
const nonEmptyExecutableExposuresSchema = z.readonly(z.tuple([ executableExposureSchema ], executableExposureSchema));
const nonEmptyPrivateRootsSchema = z.readonly(z.tuple([ nonEmptyStringSchema ], nonEmptyStringSchema));

type Exposures<Module = z.output<typeof moduleExposureSchema>> = {
    readonly modules?: NonEmptyTuple<Module> | undefined;
    readonly executables?: NonEmptyTuple<z.output<typeof executableExposureSchema>> | undefined;
    readonly privateRoots?: NonEmptyTuple<string> | undefined;
};

const exposuresSchema: z.ZodMiniType<Exposures, Exposures<z.input<typeof moduleExposureSchema>>> = z.strictObject({
    modules: z.optional(nonEmptyModuleExposuresSchema),
    executables: z.optional(nonEmptyExecutableExposuresSchema),
    privateRoots: z.optional(nonEmptyPrivateRootsSchema)
});

type ModuleExposures = {
    readonly modules: NonNullable<Exposures['modules']>;
    readonly executables?: Exposures['executables'];
};

type ExecutableExposures = {
    readonly modules?: undefined;
    readonly executables: NonNullable<Exposures['executables']>;
};

type PublicExposures = ExecutableExposures | ModuleExposures;
export type PackageInterface = Pick<Exposures, 'privateRoots'> & PublicExposures;

export const packageInterfaceSchema: z.ZodMiniType<PackageInterface> = z.readonly(z.pipe(
    exposuresSchema,
    z.custom<PackageInterface, Exposures>(function (value: Exposures) {
        return value.modules !== undefined || value.executables !== undefined;
    })
));
