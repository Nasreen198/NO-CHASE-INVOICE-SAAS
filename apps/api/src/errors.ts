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

/**
 * What an unexpected error may put in a log (Task 9, D9-01). A database error carries `detail`, `where`, `hint` and
 * the query's `parameters`, and `detail` can hold a whole row ("Failing row contains (…)", "Key (…)=(…)"): client
 * names, amounts, emails. Only the error's type, code, first line of the message, the constraint/table names and the
 * stack's code locations are kept.
 */
export function safeErr(e: unknown): Record<string, unknown> {
  const x = (e && typeof e === "object" ? e : { message: String(e) }) as Record<string, unknown>;
  const pick = (k: string) => (typeof x[k] === "string" || typeof x[k] === "number" ? x[k] : undefined);
  const stack = typeof x.stack === "string" ? x.stack.split("\n").filter((l) => /^\s+at /.test(l)).slice(0, 8).join("\n") : undefined;
  return {
    type: e instanceof Error ? e.constructor.name : typeof e,
    code: pick("code"), statusCode: pick("statusCode"),
    message: String(x.message ?? "").split("\n")[0]!.slice(0, 300),
    constraint: pick("constraint"), table: pick("table"), routine: pick("routine"),
    stack,
  };
}
