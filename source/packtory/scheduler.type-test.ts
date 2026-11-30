import { describe, expect, test } from 'tstyche';
import type { ValidConfigurationWithoutRegistryResult } from '../configuration/validation.ts';
import type { PartialError } from './operation-failures.ts';
import type { createResolveAndLinkAllValidated } from './packtory-resolve.ts';
import type { AnalyzedSchedule } from './stages/package-analysis-stage.ts';
import type { CompletedScheduleResult, ScheduledResult, Scheduler as PackageScheduler } from './scheduler.ts';

type IndependentSchedule = Parameters<PackageScheduler['runIndependentSchedule']>[0];
type DependentSchedule = Parameters<PackageScheduler['runDependencySchedule']>[0];

describe('scheduler invariants', function () {
    test('a partial result must contain at least one failure', function () {
        expect<PartialError<unknown>['failures']>().type.not.toBeAssignableFrom<readonly []>();
    });

    test('validated package schedules contain at least one nonempty generation', function () {
        type Generations = ValidConfigurationWithoutRegistryResult['packageGenerations'];
        type Generation = Generations[0];

        expect<Generations>().type.not.toBeAssignableFrom<readonly []>();
        expect<Generation>().type.not.toBeAssignableFrom<readonly []>();
        expect<Generation[0]>().type.not.toBeAssignableFrom<undefined>();
    });

    test('scheduler results preserve generation boundaries on success and failure', function () {
        type Success = Extract<ScheduledResult<string>, { readonly isOk: true; }>;
        type Completed = Extract<CompletedScheduleResult<string>, { readonly isOk: true; }>;
        type Failure = Extract<ScheduledResult<string>, { readonly isErr: true; }>;
        expect<Completed['value']>().type.not.toBeAssignableFrom<readonly []>();
        expect<Failure['error']['succeededGenerations']>().type.toBeAssignableFrom<readonly []>();
        expect<Success['value']>().type.toBe<readonly (readonly [string, ...string[]])[]>();
        expect<Success['value']>().type.not.toBeAssignableFrom<readonly [readonly []]>();
        expect<IndependentSchedule['packageGenerations']>().type.not.toBeAssignableFrom<readonly [readonly []]>();
        expect<Failure['error']['succeededGenerations']>().type.toBe<Success['value']>();
        expect<Success['value']>().type.not.toBeAssignableFrom<readonly string[]>();
    });

    test('direct resolution uses a dependency topology built during configuration validation', function () {
        type Topology = ValidConfigurationWithoutRegistryResult['dependencyTopology'];

        expect<Topology>().type.not.toBeAssignableFrom<{ readonly generations: Topology['generations']; }>();
    });

    test('independent schedules accept prepared entries without build configuration', function () {
        expect<keyof IndependentSchedule>().type.not.toBeAssignableFrom<'selectNext'>();
        expect<keyof IndependentSchedule>().type.not.toBeAssignableFrom<'createOptions'>();
        expect<keyof IndependentSchedule>().type.not.toBeAssignableFrom<'configuration'>();
        expect<keyof IndependentSchedule>().type.not.toBeAssignableFrom<'emitScheduledEvents'>();
    });

    test('a configured completion event must return a publication payload', function () {
        type CreateProgress = NonNullable<DependentSchedule['createProgressEvent']>;
        expect<ReturnType<CreateProgress>>().type.not.toBeAssignableFrom<undefined>();
    });

    test('dependent schedules provide dependency results and progress events', function () {
        type OptionsContext = Parameters<DependentSchedule['createOptions']>[0];
        expect<DependentSchedule['emitScheduledEvents']>().type.toBe<boolean>();
        expect<keyof DependentSchedule>().type.toBeAssignableFrom<'selectNext'>();
        expect<keyof OptionsContext>().type.toBeAssignableFrom<'entry'>();
        expect<keyof OptionsContext>().type.not.toBeAssignableFrom<'packageConfiguration' | 'packageName'>();
        expect<keyof OptionsContext>().type.toBeAssignableFrom<'completedDependencies'>();
    });

    test('dependent schedules distinguish resolution and publication dependency groups', function () {
        type Direct = Extract<DependentSchedule, { readonly dependencyScope: 'direct'; }>;
        type Closure = Extract<DependentSchedule, { readonly dependencyScope: 'closure'; }>;
        expect<keyof Direct>().type.not.toBeAssignableFrom<'packageConfiguration' | 'packageGenerations'>();
        expect<keyof Closure>().type.not.toBeAssignableFrom<'packageConfiguration'>();
        expect<Closure['packageGenerations'][number][number]['packagePlan']['packageConfiguration']>().type.toBe<
            ValidConfigurationWithoutRegistryResult['packageGenerations'][number][number]
        >();
        expect<Closure['packageGenerations']>().type.not.toBeAssignableFrom<
            ValidConfigurationWithoutRegistryResult['packageGenerations']
        >();
        type DirectGroups = keyof Parameters<Direct['createOptions']>[0]['completedDependencies'];
        type ClosureGroups = keyof Parameters<Closure['createOptions']>[0]['completedDependencies'];
        expect<DirectGroups>().type.toBe<'bundleDependencies' | 'bundlePeerDependencies'>();
        expect<ClosureGroups>().type.toBe<DirectGroups | 'bundleDependencyClosure'>();
    });

    test('resolved packages stay grouped in the completed schedule', function () {
        type Resolution = Awaited<ReturnType<ReturnType<typeof createResolveAndLinkAllValidated>>>;
        type Schedule = Extract<Resolution, { readonly isOk: true; }>['value'];
        type Generations = AnalyzedSchedule['generations'];
        type Package = Generations[number][number];

        expect<Schedule>().type.not.toBeAssignableFrom<Generations>();
        expect<Schedule>().type.not.toBeAssignableFrom<AnalyzedSchedule>();
        expect<Generations>().type.not.toBeAssignableFrom<readonly Package[]>();
        expect<Generations>().type.not.toBeAssignableFrom<readonly []>();
        expect<keyof Package>().type.not.toBeAssignableFrom<'generationIndex' | 'packageConfiguration'>();
    });
});
