import type { AuthenticationResolution } from './registry-authentication-configuration.ts';

const unauthorizedStatusCode = 401;
const forbiddenStatusCode = 403;

function isAuthenticationFailure(error: unknown): boolean {
    const statusCode: unknown = error instanceof Object && Object.hasOwn(error, 'statusCode')
        ? Reflect.get(error, 'statusCode')
        : undefined;
    return statusCode === forbiddenStatusCode || statusCode === unauthorizedStatusCode;
}

export async function retryWithFallbackAuthentication<T>(
    authentication: AuthenticationResolution,
    run: (authentication: AuthenticationResolution) => Promise<T>
): Promise<T> {
    try {
        return await run(authentication);
    } catch (error: unknown) {
        const { retry } = authentication;
        if (retry === undefined || !isAuthenticationFailure(error)) {
            throw error;
        }
        return run(retry());
    }
}
