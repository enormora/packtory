import { z } from 'zod/mini';
import { nonEmptyStringSchema } from './base-validations.ts';

export type PackageExportKey = '.' | `./${string}`;

const exportKeySchema: z.ZodMiniPipe<z.ZodMiniString<string>, z.ZodMiniCustom<PackageExportKey, string>> = z.pipe(
    z.string(),
    z.custom<PackageExportKey, string>(function (value: string) {
        return value === '.' || value.startsWith('./');
    })
);

type ModuleExposureShape = {
    readonly root: typeof nonEmptyStringSchema;
    readonly export: typeof exportKeySchema;
};
type ExecutableExposureShape = {
    readonly root: typeof nonEmptyStringSchema;
    readonly name: typeof nonEmptyStringSchema;
};

const moduleExposureSchema: z.ZodMiniReadonly<z.ZodMiniObject<ModuleExposureShape, z.core.$strict>> = z.readonly(
    z.strictObject({
        root: nonEmptyStringSchema,
        export: exportKeySchema
    })
);

const executableExposureSchema: z.ZodMiniReadonly<z.ZodMiniObject<ExecutableExposureShape, z.core.$strict>> =
    z.readonly(
        z.strictObject({
            root: nonEmptyStringSchema,
            name: nonEmptyStringSchema
        })
    );

const nonEmptyModuleExposuresSchema: z.ZodMiniReadonly<
    z.ZodMiniTuple<readonly [typeof moduleExposureSchema], typeof moduleExposureSchema>
> = z.readonly(
    z.tuple([ moduleExposureSchema ], moduleExposureSchema)
);
const nonEmptyExecutableExposuresSchema: z.ZodMiniReadonly<
    z.ZodMiniTuple<readonly [typeof executableExposureSchema], typeof executableExposureSchema>
> = z.readonly(
    z.tuple([ executableExposureSchema ], executableExposureSchema)
);
const nonEmptyPrivateRootsSchema: z.ZodMiniReadonly<
    z.ZodMiniTuple<readonly [typeof nonEmptyStringSchema], typeof nonEmptyStringSchema>
> = z.readonly(
    z.tuple([ nonEmptyStringSchema ], nonEmptyStringSchema)
);

type ExposuresShape = {
    readonly modules: z.ZodMiniOptional<typeof nonEmptyModuleExposuresSchema>;
    readonly executables: z.ZodMiniOptional<typeof nonEmptyExecutableExposuresSchema>;
    readonly privateRoots: z.ZodMiniOptional<typeof nonEmptyPrivateRootsSchema>;
};

const exposuresSchema: z.ZodMiniObject<ExposuresShape, z.core.$strict> = z.strictObject({
    modules: z.optional(nonEmptyModuleExposuresSchema),
    executables: z.optional(nonEmptyExecutableExposuresSchema),
    privateRoots: z.optional(nonEmptyPrivateRootsSchema)
});

type Exposures = Readonly<z.infer<typeof exposuresSchema>>;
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

export const packageInterfaceSchema = z.readonly(z.pipe(
    exposuresSchema,
    z.custom<PackageInterface, Exposures>(function (value: Exposures) {
        return value.modules !== undefined || value.executables !== undefined;
    })
));
