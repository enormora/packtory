import { createTarballBuilder, type TarballBuilder } from '../tar/tarball-builder.ts';
import { withPromiseDeadline } from './promise-with-deadline.ts';

export const emptyTarball: Buffer = Buffer.from([
    31,
    139,
    8,
    0,
    0,
    0,
    0,
    0,
    2,
    255,
    99,
    96,
    24,
    5,
    163,
    96,
    20,
    140,
    84,
    0,
    0,
    46,
    175,
    181,
    239,
    0,
    4,
    0,
    0
]);

export const tarballWithOneFile: Buffer = Buffer.from(
    [
        [ 31, 139, 8, 0, 0, 0, 0, 0, 2, 255, 43, 72, 76, 206, 78, 76, 79, 213 ],
        [ 79, 203, 207, 215, 203, 42, 102, 160, 9, 48, 48, 48, 48, 51, 49, 81 ],
        [ 0, 209, 64, 128, 78, 131, 128, 177, 2, 130, 109, 160, 96, 96, 104, 104 ],
        [ 102, 110, 4, 148, 103, 160, 3, 40, 45, 46, 73, 44, 2, 58, 133, 10, 158 ],
        [ 68, 241, 220, 16, 1, 192, 120, 103, 24, 5, 163, 96, 20, 140, 130, 81, 48 ],
        [ 242, 0, 0, 60, 78, 198, 6, 0, 8, 0, 0 ]
    ]
        .flat()
);

export async function packIntoTarball(files: Parameters<TarballBuilder['build']>[0]): Promise<Buffer> {
    return withPromiseDeadline(createTarballBuilder().build(files), 'tarball', 1000);
}
