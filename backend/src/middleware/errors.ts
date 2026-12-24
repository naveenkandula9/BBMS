import type { ErrorRequestHandler } from "express";
import { ZodError } from "zod";

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

export const handleError: ErrorRequestHandler = (
  error,
  request,
  response,
  next,
) => {
  if (response.headersSent) return next(error);
  const requestId = String(request.id);
  if (error instanceof ZodError) {
    response.status(422).json({
      error: {
        code: "VALIDATION_ERROR",
        message: "Check the supplied values.",
        fields: error.issues.map(({ path, message }) => ({ path, message })),
      },
      requestId,
    });
    return;
  }
  if (error instanceof ApiError) {
    response
      .status(error.status)
      .json({ error: { code: error.code, message: error.message }, requestId });
    return;
  }
  if (
    error?.type === "entity.parse.failed" ||
    error?.type === "entity.too.large"
  ) {
    const tooLarge = error.type === "entity.too.large";
    response.status(tooLarge ? 413 : 400).json({
      error: {
        code: tooLarge ? "BODY_TOO_LARGE" : "INVALID_JSON",
        message: tooLarge
          ? "Request body is too large."
          : "Request body must contain valid JSON.",
      },
      requestId,
    });
    return;
  }
  if (
    error?.name === "PrismaClientKnownRequestError" &&
    ["P2002", "P2034"].includes(error.code)
  ) {
    response.status(409).json({
      error: {
        code: "STATE_CONFLICT",
        message: "The record changed. Refresh and try again.",
      },
      requestId,
    });
    return;
  }
  request.log.error(
    { errorType: error instanceof Error ? error.name : "UnknownError" },
    "Request failed",
  );
  response.status(500).json({
    error: { code: "INTERNAL_ERROR", message: "Something went wrong." },
    requestId,
  });
};
