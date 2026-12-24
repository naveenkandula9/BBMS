import { createHash, randomBytes } from "node:crypto";
import { Algorithm, hash, verify } from "@node-rs/argon2";
import { jwtVerify, SignJWT } from "jose";
import type { Logger } from "pino";
import type { z } from "zod";
import type { Config } from "../../config/env.js";
import {
  Prisma,
  type PrismaClient,
  type Session,
  type TokenPurpose,
  type User,
} from "../../generated/prisma/client.js";
import { ApiError } from "../../middleware/errors.js";
import { recordAudit } from "../audit/record.js";
import type { SendAuthMail } from "./mail.js";
import type { loginSchema, registerSchema } from "./schemas.js";

const HOUR = 3_600_000;
const DAYS = 24 * HOUR;
const passwordOptions = {
  algorithm: Algorithm.Argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
};
const accessLifetime = "10m";
const invalidCredentials = () =>
  new ApiError(401, "INVALID_CREDENTIALS", "Email or password is incorrect.");
const invalidSession = () =>
  new ApiError(401, "INVALID_SESSION", "Please sign in to continue.");
const invalidLink = () =>
  new ApiError(
    400,
    "INVALID_LINK",
    "This link is invalid or has expired. Request a new link.",
  );
const createToken = () => randomBytes(32).toString("base64url");
const digest = (token: string) =>
  createHash("sha256").update(token).digest("hex");

export const hashPassword = (password: string) =>
  hash(password, passwordOptions);

function publicUser(user: User) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    phone: user.phone,
    role: user.role,
    emailVerified: Boolean(user.emailVerifiedAt),
  };
}

export function createAuthService(
  database: PrismaClient,
  config: Config,
  sendMail: SendAuthMail,
  logger: Logger,
) {
  const jwtSecret = new TextEncoder().encode(config.JWT_SECRET);
  const placeholderPassword = hashPassword(createToken());

  async function deliver(email: string, purpose: TokenPurpose, token: string) {
    try {
      await sendMail(email, purpose, token);
    } catch {
      logger.warn({ purpose }, "Authentication email delivery failed");
    }
  }

  async function issueAccess(
    user: User,
    session: Session,
    refreshToken: string,
  ) {
    const accessToken = await new SignJWT({ sid: session.id })
      .setProtectedHeader({ alg: "HS256", typ: "JWT" })
      .setIssuer("bbms")
      .setAudience("bbms-web")
      .setSubject(user.id)
      .setIssuedAt()
      .setExpirationTime(accessLifetime)
      .sign(jwtSecret);
    return {
      data: { user: publicUser(user), accessToken },
      refreshToken,
      session,
    };
  }

  async function requestLink(email: string, purpose: TokenPurpose) {
    const user = await database.user.findUnique({ where: { email } });
    if (
      !user ||
      user.suspendedAt ||
      (purpose === "EMAIL_VERIFICATION" && user.emailVerifiedAt)
    )
      return;
    const token = createToken();
    const expiresAt = new Date(
      Date.now() + (purpose === "EMAIL_VERIFICATION" ? DAYS : HOUR / 2),
    );
    await database.actionToken.create({
      data: { digest: digest(token), userId: user.id, purpose, expiresAt },
    });
    await deliver(email, purpose, token);
  }

  async function consumeLink(
    token: string,
    purpose: TokenPurpose,
    requestId: string,
    passwordHash?: string,
  ) {
    const tokenDigest = digest(token);
    const candidate = await database.actionToken.findUnique({
      where: { digest: tokenDigest },
      select: { userId: true },
    });
    if (!candidate) throw invalidLink();
    await database.$transaction(async (tx) => {
      const now = new Date();
      const updated = await tx.user.updateMany({
        where: { id: candidate.userId, suspendedAt: null },
        data:
          purpose === "EMAIL_VERIFICATION"
            ? { emailVerifiedAt: now }
            : { passwordHash },
      });
      if (updated.count !== 1) throw invalidLink();
      const claimed = await tx.actionToken.updateMany({
        where: {
          digest: tokenDigest,
          purpose,
          usedAt: null,
          expiresAt: { gt: now },
        },
        data: { usedAt: now },
      });
      if (claimed.count !== 1) throw invalidLink();
      await tx.actionToken.updateMany({
        where: { userId: candidate.userId, purpose, usedAt: null },
        data: { usedAt: now },
      });
      if (purpose === "PASSWORD_RESET") {
        await tx.session.updateMany({
          where: { userId: candidate.userId, revokedAt: null },
          data: { revokedAt: now },
        });
      }
      await recordAudit(tx, {
        actorId: candidate.userId,
        action:
          purpose === "EMAIL_VERIFICATION"
            ? "EMAIL_VERIFIED"
            : "PASSWORD_RESET",
        entityType: "User",
        entityId: candidate.userId,
        requestId,
      });
    });
  }

  return {
    async register(input: z.infer<typeof registerSchema>, requestId: string) {
      const passwordHash = await hashPassword(input.password);
      try {
        await database.$transaction(async (tx) => {
          const user = await tx.user.create({
            data: {
              name: input.name,
              email: input.email,
              phone: input.phone,
              role: input.accountType,
              passwordHash,
              consentedAt: new Date(),
            },
          });
          await recordAudit(tx, {
            actorId: user.id,
            action: "USER_REGISTERED",
            entityType: "User",
            entityId: user.id,
            requestId,
          });
        });
      } catch (error) {
        if (!(
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === "P2002"
        ))
          throw error;
      }
      await requestLink(input.email, "EMAIL_VERIFICATION");
    },

    async login(input: z.infer<typeof loginSchema>, requestId: string) {
      const user = await database.user.findUnique({
        where: { email: input.email },
      });
      const matches = await verify(
        user?.passwordHash ?? (await placeholderPassword),
        input.password,
      );
      if (!user || !matches || user.suspendedAt) {
        await recordAudit(database, {
          actorId: user?.id,
          action: "LOGIN_REJECTED",
          entityType: "Session",
          requestId,
        });
        throw invalidCredentials();
      }
      if (!user.emailVerifiedAt)
        throw new ApiError(
          403,
          "EMAIL_UNVERIFIED",
          "Verify your email address before signing in.",
        );
      const refreshToken = createToken();
      const session = await database.$transaction(async (tx) => {
        const valid = await tx.user.updateMany({
          where: {
            id: user.id,
            suspendedAt: null,
            passwordHash: user.passwordHash,
          },
          data: { updatedAt: new Date() },
        });
        if (valid.count !== 1) throw invalidCredentials();
        const created = await tx.session.create({
          data: {
            userId: user.id,
            remember: input.remember,
            expiresAt: new Date(
              Date.now() + (input.remember ? 30 * DAYS : 12 * HOUR),
            ),
            tokens: { create: { digest: digest(refreshToken) } },
          },
        });
        await recordAudit(tx, {
          actorId: user.id,
          action: "LOGIN",
          entityType: "Session",
          entityId: created.id,
          requestId,
        });
        return created;
      });
      return issueAccess(user, session, refreshToken);
    },

    async refresh(token: string | undefined, requestId: string) {
      if (!token) throw invalidSession();
      const refreshToken = createToken();
      const result = await database.$transaction(async (tx) => {
        const key = digest(token);
        const previous = await tx.refreshToken.findUnique({
          where: { digest: key },
          include: { session: { include: { user: true } } },
        });
        const now = new Date();
        if (
          !previous ||
          previous.session.revokedAt ||
          previous.session.expiresAt <= now ||
          previous.session.user.suspendedAt
        )
          return null;
        const changed = await tx.refreshToken.updateMany({
          where: { digest: key, usedAt: null },
          data: { usedAt: now },
        });
        if (changed.count !== 1) {
          await tx.session.updateMany({
            where: { id: previous.sessionId, revokedAt: null },
            data: { revokedAt: now },
          });
          await recordAudit(tx, {
            actorId: previous.session.userId,
            action: "SESSION_TOKEN_REUSED",
            entityType: "Session",
            entityId: previous.sessionId,
            requestId,
          });
          return null;
        }
        await tx.refreshToken.create({
          data: { digest: digest(refreshToken), sessionId: previous.sessionId },
        });
        return previous.session;
      });
      if (!result) throw invalidSession();
      return issueAccess(result.user, result, refreshToken);
    },

    async authenticate(header: string | undefined) {
      if (!header?.startsWith("Bearer ")) throw invalidSession();
      const payload = await jwtVerify(header.slice(7), jwtSecret, {
        issuer: "bbms",
        audience: "bbms-web",
        algorithms: ["HS256"],
      })
        .then(({ payload }) => payload)
        .catch(() => undefined);
      if (!payload?.sub || typeof payload.sid !== "string")
        throw invalidSession();
      const session = await database.session.findFirst({
        where: {
          id: payload.sid,
          userId: payload.sub,
          revokedAt: null,
          expiresAt: { gt: new Date() },
          user: { suspendedAt: null, emailVerifiedAt: { not: null } },
        },
        include: { user: true },
      });
      if (!session) throw invalidSession();
      return { sessionId: session.id, user: publicUser(session.user) };
    },

    async logout(token: string | undefined, requestId: string) {
      if (!token) return;
      await database.$transaction(async (tx) => {
        const found = await tx.refreshToken.findUnique({
          where: { digest: digest(token) },
          include: { session: true },
        });
        if (!found) return;
        const revoked = await tx.session.updateMany({
          where: { id: found.sessionId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        if (revoked.count)
          await recordAudit(tx, {
            actorId: found.session.userId,
            action: "LOGOUT",
            entityType: "Session",
            entityId: found.sessionId,
            requestId,
          });
      });
    },

    requestLink,
    verifyEmail: (token: string, requestId: string) =>
      consumeLink(token, "EMAIL_VERIFICATION", requestId),
    resetPassword: async (token: string, password: string, requestId: string) =>
      consumeLink(
        token,
        "PASSWORD_RESET",
        requestId,
        await hashPassword(password),
      ),

    async changePassword(
      userId: string,
      currentPassword: string,
      password: string,
      requestId: string,
    ) {
      const user = await database.user.findUniqueOrThrow({
        where: { id: userId },
      });
      if (!(await verify(user.passwordHash, currentPassword)))
        throw new ApiError(
          422,
          "INCORRECT_PASSWORD",
          "Current password is incorrect.",
        );
      const passwordHash = await hashPassword(password);
      await database.$transaction(async (tx) => {
        const changed = await tx.user.updateMany({
          where: {
            id: userId,
            passwordHash: user.passwordHash,
            suspendedAt: null,
          },
          data: { passwordHash },
        });
        if (!changed.count) throw invalidSession();
        const now = new Date();
        await tx.session.updateMany({
          where: { userId, revokedAt: null },
          data: { revokedAt: now },
        });
        await tx.actionToken.updateMany({
          where: { userId, purpose: "PASSWORD_RESET", usedAt: null },
          data: { usedAt: now },
        });
        await recordAudit(tx, {
          actorId: userId,
          action: "PASSWORD_CHANGED",
          entityType: "User",
          entityId: userId,
          requestId,
        });
      });
    },
  };
}

export type AuthService = ReturnType<typeof createAuthService>;
