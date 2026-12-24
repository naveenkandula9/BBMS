import nodemailer from "nodemailer";
import type { Config } from "../../config/env.js";

export type SendAuthMail = (
  email: string,
  purpose: "EMAIL_VERIFICATION" | "PASSWORD_RESET",
  token: string,
) => Promise<void>;

export function createAuthMailer(config: Config): SendAuthMail {
  const transport = nodemailer.createTransport({
    host: config.SMTP_HOST,
    port: config.SMTP_PORT,
    secure: config.SMTP_SECURE,
    auth: config.SMTP_USER
      ? { user: config.SMTP_USER, pass: config.SMTP_PASSWORD }
      : undefined,
    connectionTimeout: 5000,
    socketTimeout: 8000,
  });
  return async (email, purpose, token) => {
    const verification = purpose === "EMAIL_VERIFICATION";
    const url = new URL(
      verification ? "/verify-email" : "/reset-password",
      config.APP_ORIGIN,
    );
    url.hash = token;
    await transport.sendMail({
      from: config.SMTP_FROM,
      to: email,
      subject: verification
        ? "Verify your BBMS email address"
        : "Reset your BBMS password",
      text: `${verification ? "Verify your account" : "Choose a new password"} using this one-time link:\n${url.href}\n\nIf you did not request this message, you can ignore it.`,
    });
  };
}
