import { Project } from 'ts-morph';

const packageProjects = new WeakMap<Project, Project>();
const bundleProjects = new WeakMap<Project, Project>();

function createPackageProject(bundleProject: Project): Project {
    const packageProject = new Project({
        compilerOptions: bundleProject.getCompilerOptions(),
        fileSystem: bundleProject.getFileSystem(),
        skipLoadingLibFiles: true
    });
    packageProjects.set(bundleProject, packageProject);
    bundleProjects.set(packageProject, bundleProject);
    return packageProject;
}

export function bundleProjectOf(project: Project): Project {
    return bundleProjects.get(project) ?? project;
}

export function packageProjectOf(project: Project): Project {
    const bundleProject = bundleProjectOf(project);
    return packageProjects.get(bundleProject) ?? createPackageProject(bundleProject);
}
