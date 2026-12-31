import {
    vendorMaterializerFailureType,
    type VendorMaterializerFailure
} from '../vendor-materializer/vendor-materializer-failure.ts';
import { packPackageFailureType, type PackPackageFailure } from './packtory-results.ts';

export function mapMaterializerFailure(packageName: string, error: VendorMaterializerFailure): PackPackageFailure {
    if (error.type === vendorMaterializerFailureType.dependencyNotFound) {
        return {
            type: packPackageFailureType.vendorDependencyNotFound,
            packageName,
            sourcePackageName: error.sourcePackageName,
            dependencyName: error.dependencyName
        };
    }

    if (error.type === vendorMaterializerFailureType.symlinkTargetOutsidePackage) {
        return {
            type: packPackageFailureType.vendorSymlinkTargetOutsidePackage,
            packageName,
            vendoredPackageName: error.packageName,
            entryRelativePath: error.entryRelativePath,
            resolvedTargetPath: error.resolvedTargetPath
        };
    }

    return {
        type: packPackageFailureType.vendorInvalidDependencyName,
        packageName,
        sourcePackageName: error.sourcePackageName,
        invalidDependencyName: error.invalidDependencyName
    };
}
