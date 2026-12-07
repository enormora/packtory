import assert from 'node:assert';
import { suite, test } from 'mocha';
import { Project } from 'ts-morph';
import { createProject } from '../test-libraries/typescript-project.ts';
import { bundleProjectOf, packageProjectOf } from './package-project.ts';

suite('package project', function () {
    test('keeps package files out of the bundle project', async function () {
        const bundleProject = createProject();
        await bundleProject.getFileSystem().writeFile(
            '/repo/node_modules/dependency/index.js',
            'export const value = 1;'
        );

        const packageProject = packageProjectOf(bundleProject);
        const packageSource = packageProject.addSourceFileAtPath('/repo/node_modules/dependency/index.js');

        assert.notStrictEqual(packageProject, bundleProject);
        assert.strictEqual(packageSource.getFullText(), 'export const value = 1;');
        assert.strictEqual(bundleProject.getSourceFile('/repo/node_modules/dependency/index.js'), undefined);
    });

    test('shares one package project per bundle project', function () {
        const bundleProject = createProject();
        const packageProject = packageProjectOf(bundleProject);

        assert.strictEqual(packageProjectOf(bundleProject), packageProject);
        assert.strictEqual(packageProjectOf(packageProject), packageProject);
        assert.notStrictEqual(packageProjectOf(createProject()), packageProject);
    });

    test('maps a package project back to its bundle project', function () {
        const bundleProject = createProject();

        assert.strictEqual(bundleProjectOf(packageProjectOf(bundleProject)), bundleProject);
        assert.strictEqual(bundleProjectOf(bundleProject), bundleProject);
    });

    test('compiles package files with the bundle project compiler options', function () {
        const bundleProject = createProject();

        assert.deepStrictEqual(
            packageProjectOf(bundleProject).getCompilerOptions(),
            bundleProject.getCompilerOptions()
        );
    });

    test('does not load the TypeScript library declarations', function () {
        const bundleProject = new Project({
            useInMemoryFileSystem: true,
            skipLoadingLibFiles: true,
            compilerOptions: { allowJs: true }
        });
        const packageProject = packageProjectOf(bundleProject);
        packageProject.createSourceFile('/repo/node_modules/dependency/index.js', 'export const value = 1;');

        assert.deepStrictEqual(
            packageProject.getProgram().compilerObject.getSourceFiles().map(function (source) {
                return source.fileName;
            }),
            [ '/repo/node_modules/dependency/index.js' ]
        );
    });
});
