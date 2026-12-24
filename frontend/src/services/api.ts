interface ErrorBody {
  error?: {
    code: string;
    message: string;
    fields?: { path: PropertyKey[]; message: string }[];
  };
}

export class HttpError extends Error {
  constructor(
    public status: number,
    public details?: ErrorBody["error"],
  ) {
    super(details?.message ?? "The service could not be reached.");
  }
}

export async function api<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const headers = new Headers(options.headers);
  if (!headers.has("Accept")) headers.set("Accept", "application/json");
  if (options.body) headers.set("Content-Type", "application/json");
  if (options.method && !["GET", "HEAD"].includes(options.method.toUpperCase()))
    headers.set("X-BBMS-Request", "1");
  const response = await fetch(`/api/v1${path}`, {
    ...options,
    headers,
    credentials: "same-origin",
  });
  if (!response.ok) {
    const payload: ErrorBody = await response.json().catch(() => ({}));
    throw new HttpError(response.status, payload.error);
  }
  if (response.status === 204) return undefined as T;
  if (
    headers.get("Accept") === "application/pdf" ||
    headers.get("Accept") === "text/csv"
  )
    return (await response.blob()) as T;
  const payload: { data: T } = await response.json();
  return payload.data;
}
