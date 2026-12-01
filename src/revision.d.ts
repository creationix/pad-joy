// What revision's own module for calling SQL actions gives a page. The
// tsconfig points "/_revision/sql.js" here, since the real one is on the server.
export function sql(action: string, params?: Record<string, unknown>): Promise<Record<string, unknown>[]>;
