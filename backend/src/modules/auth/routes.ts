import { Router, type CookieOptions, type RequestHandler } from "express";
import { rateLimit } from "express-rate-limit";
import type { Config } from "../../config/env.js";
import { ApiError } from "../../middleware/errors.js";
import {
  changeSchema,
  emailSchema,
  loginSchema,
  registerSchema,
  resetSchema,
  verifySchema,
} from "./schemas.js";
import type { AuthService } from "./service.js";

const refreshCookie = "bbms_refresh";

export function requireBrowserMutation(origin: string): RequestHandler {
  return (request, _response, next) => {
    if (
      request.get("Origin") !== origin ||
      request.get("X-BBMS-Request") !== "1"
    ) {
      return next(
        new ApiError(
          403,
          "INVALID_ORIGIN",
          "This action must be submitted from the BBMS application.",
        ),
      );
    }
    next();
  };
}

export function authRoutes(auth: AuthService, config: Config) {
  const router = Router();
  const cookieOptions: CookieOptions = {
    httpOnly: true,
    sameSite: "strict",
    secure: config.NODE_ENV === "production",
    path: "/api/v1/auth",
  };
  const browserMutation = requireBrowserMutation(config.APP_ORIGIN);
  const limit = (count: number) =>
    rateLimit({
      windowMs: 15 * 60_000,
      limit: count,
      standardHeaders: "draft-8",
      legacyHeaders: false,
      handler: (request, response) =>
        response.status(429).json({
          error: {
            code: "RATE_LIMITED",
            message: "Too many attempts. Try again later.",
          },
          requestId: request.id,
        }),
    });
  const linkLimit = limit(12);

  router.post(
    "/register",
    browserMutation,
    linkLimit,
    async (request, response) => {
      await auth.register(
        registerSchema.parse(request.body),
        String(request.id),
      );
      response.status(202).json({
        data: {
          message:
            "Check your email for a verification link if the account can be registered.",
        },
        requestId: request.id,
      });
    },
  );
  router.post(
    "/login",
    browserMutation,
    limit(12),
    async (request, response) => {
      const result = await auth.login(
        loginSchema.parse(request.body),
        String(request.id),
      );
      response.cookie(refreshCookie, result.refreshToken, {
        ...cookieOptions,
        expires: result.session.remember ? result.session.expiresAt : undefined,
      });
      response.json({ data: result.data, requestId: request.id });
    },
  );
  router.post(
    "/refresh",
    browserMutation,
    limit(120),
    async (request, response, next) => {
      try {
        const result = await auth.refresh(
          request.cookies[refreshCookie],
          String(request.id),
        );
        response.cookie(refreshCookie, result.refreshToken, {
          ...cookieOptions,
          expires: result.session.remember
            ? result.session.expiresAt
            : undefined,
        });
        response.json({ data: result.data, requestId: request.id });
      } catch (error) {
        if (error instanceof ApiError && error.status === 401)
          response.clearCookie(refreshCookie, cookieOptions);
        next(error);
      }
    },
  );
  router.post("/logout", browserMutation, async (request, response) => {
    await auth.logout(request.cookies[refreshCookie], String(request.id));
    response.clearCookie(refreshCookie, cookieOptions).sendStatus(204);
  });
  router.get("/me", async (request, response) => {
    const { user } = await auth.authenticate(request.get("Authorization"));
    response.json({ data: user, requestId: request.id });
  });
  router.post(
    "/resend-verification",
    browserMutation,
    linkLimit,
    async (request, response) => {
      await auth.requestLink(
        emailSchema.parse(request.body).email,
        "EMAIL_VERIFICATION",
      );
      response.status(202).json({
        data: {
          message: "If the account needs verification, a link will be sent.",
        },
        requestId: request.id,
      });
    },
  );
  router.post(
    "/verify-email",
    browserMutation,
    linkLimit,
    async (request, response) => {
      await auth.verifyEmail(
        verifySchema.parse(request.body).token,
        String(request.id),
      );
      response.sendStatus(204);
    },
  );
  router.post(
    "/forgot-password",
    browserMutation,
    linkLimit,
    async (request, response) => {
      await auth.requestLink(
        emailSchema.parse(request.body).email,
        "PASSWORD_RESET",
      );
      response.status(202).json({
        data: {
          message:
            "If the account is eligible, a password reset link will be sent.",
        },
        requestId: request.id,
      });
    },
  );
  router.post(
    "/reset-password",
    browserMutation,
    linkLimit,
    async (request, response) => {
      const { token, password } = resetSchema.parse(request.body);
      await auth.resetPassword(token, password, String(request.id));
      response.clearCookie(refreshCookie, cookieOptions).sendStatus(204);
    },
  );
  router.post(
    "/change-password",
    browserMutation,
    limit(12),
    async (request, response) => {
      const { user } = await auth.authenticate(request.get("Authorization"));
      const { currentPassword, password } = changeSchema.parse(request.body);
      await auth.changePassword(
        user.id,
        currentPassword,
        password,
        String(request.id),
      );
      response.clearCookie(refreshCookie, cookieOptions).sendStatus(204);
    },
  );
  return router;
}
