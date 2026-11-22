/** API errors use one shape: { code, message, details } (PRD §9.8). */
export class ApiError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
  }
}

export const unauthorized = () => new ApiError(401, "unauthorized", "Sign in again to continue.");
export const forbidden = (why = "Your role does not allow this action.") => new ApiError(403, "forbidden", why);
export const notFound = (what = "Not found") => new ApiError(404, "not_found", what);
export const conflict = (code: string, message: string) => new ApiError(409, code, message);
