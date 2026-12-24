import { zodResolver } from "@hookform/resolvers/zod";
import { useState, type ReactNode } from "react";
import { useForm, type UseFormRegisterReturn } from "react-hook-form";
import { Link, Navigate, useLocation, useNavigate } from "react-router";
import { z } from "zod";
import { PasswordInput } from "@/components/forms/password-input";
import { Button } from "@/components/ui/button";
import { api } from "@/services/api";
import { useSession } from "./session";
import { useLocale } from "@/lib/locale";

const newPassword = z
  .string()
  .min(12, "Use at least 12 characters.")
  .max(128, "Use at most 128 characters.");
const email = z
  .email("Enter a valid email address.")
  .max(254, "Email must be at most 254 characters.");
const confirmation = (data: { password: string; confirm: string }) =>
  data.password === data.confirm;
const registerSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, "Enter your name.")
      .max(120, "Name must be at most 120 characters."),
    email,
    phone: z
      .string()
      .trim()
      .min(7, "Enter a valid phone number.")
      .max(32, "Enter a valid phone number.")
      .regex(/^[+\d][\d ()+-]+$/, "Enter a valid phone number."),
    accountType: z.enum(["DONOR", "PATIENT"]),
    password: newPassword,
    confirm: z.string(),
    consent: z.boolean().refine(Boolean, "Consent is required."),
  })
  .refine(confirmation, {
    path: ["confirm"],
    message: "Passwords must match.",
  });
const loginSchema = z.object({
  email,
  password: z
    .string()
    .min(1, "Enter your password.")
    .max(128, "Use at most 128 characters."),
  remember: z.boolean(),
});
const emailSchema = z.object({ email });
const resetSchema = z
  .object({ password: newPassword, confirm: z.string() })
  .refine(confirmation, {
    path: ["confirm"],
    message: "Passwords must match.",
  });
const changeSchema = z
  .object({
    currentPassword: z
      .string()
      .min(1, "Enter your current password.")
      .max(128, "Use at most 128 characters."),
    password: newPassword,
    confirm: z.string(),
  })
  .refine(confirmation, {
    path: ["confirm"],
    message: "Passwords must match.",
  });

function Frame({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  const { t } = useLocale();
  return (
    <main id="main" className="mx-auto max-w-lg px-6 py-12 sm:py-16">
      <section className="rounded-2xl border border-border bg-card p-6 shadow-sm sm:p-9">
        <h1 className="text-3xl font-semibold tracking-tight">{t(title)}</h1>
        {description && (
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            {t(description)}
          </p>
        )}
        <div className="mt-6">{children}</div>
      </section>
    </main>
  );
}

function Field({
  label,
  registration,
  error,
  type = "text",
  autoComplete,
}: {
  label: string;
  registration: UseFormRegisterReturn;
  error?: string;
  type?: string;
  autoComplete?: string;
}) {
  const { t } = useLocale();
  const id = registration.name;
  const props = {
    ...registration,
    id,
    autoComplete,
    "aria-invalid": Boolean(error),
    "aria-describedby": error ? `${id}-error` : undefined,
  };
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="text-sm font-semibold">
        {t(label)}
      </label>
      {type === "password" ? (
        <PasswordInput {...props} />
      ) : (
        <input {...props} className="field" type={type} />
      )}
      {error && (
        <p id={`${id}-error`} className="form-error">
          {t(error)}
        </p>
      )}
    </div>
  );
}

const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : "Try again in a moment.";

export function LoginPage() {
  const { t } = useLocale();
  const { signIn, session } = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const [notice, setNotice] = useState("");
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "", remember: false },
  });
  if (session) return <Navigate to="/dashboard" replace />;
  const next =
    typeof location.state?.next === "string" &&
    location.state.next.startsWith("/") &&
    !location.state.next.startsWith("//")
      ? location.state.next
      : "/dashboard";
  return (
    <Frame title="Sign in" description="Access your BBMS account.">
      <form
        noValidate
        className="grid gap-4"
        onSubmit={handleSubmit(async ({ email, password, remember }) => {
          setNotice("");
          try {
            await signIn(email, password, remember);
            navigate(next, { replace: true });
          } catch (error) {
            setNotice(errorMessage(error));
          }
        })}
      >
        <Field
          label="Email address"
          type="email"
          autoComplete="username"
          registration={register("email")}
          error={errors.email?.message}
        />
        <Field
          label="Password"
          type="password"
          autoComplete="current-password"
          registration={register("password")}
          error={errors.password?.message}
        />
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <label className="flex items-center gap-2">
            <input type="checkbox" {...register("remember")} />{" "}
            {t("Remember me")}
          </label>
          <Link className="form-link" to="/forgot-password">
            {t("Forgot password?")}
          </Link>
        </div>
        {notice && (
          <p role="alert" className="form-error">
            {t(notice)}
          </p>
        )}
        <Button type="submit" disabled={isSubmitting}>
          {t(isSubmitting ? "Signing in…" : "Sign in")}
        </Button>
      </form>
      <div className="mt-5 flex flex-wrap gap-x-4 gap-y-2 text-sm">
        <Link className="form-link" to="/register">
          {t("Create an account")}
        </Link>
        <Link className="form-link" to="/resend-verification">
          {t("Resend verification")}
        </Link>
      </div>
    </Frame>
  );
}

export function RegisterPage() {
  const { t } = useLocale();
  const [notice, setNotice] = useState<{ text: string; error: boolean }>();
  const [strength, setStrength] = useState(0);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<z.infer<typeof registerSchema>>({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      name: "",
      email: "",
      phone: "",
      accountType: "DONOR",
      password: "",
      confirm: "",
      consent: false,
    },
  });
  return (
    <Frame
      title="Create an account"
      description="Register as a donor or public user. Verified organizations manage staff access."
    >
      <form
        noValidate
        className="grid gap-4"
        onSubmit={handleSubmit(
          async ({ name, email, phone, accountType, password, consent }) => {
            setNotice(undefined);
            try {
              const { message } = await api<{ message: string }>(
                "/auth/register",
                {
                  method: "POST",
                  body: JSON.stringify({
                    name,
                    email,
                    phone,
                    accountType,
                    password,
                    consent,
                  }),
                },
              );
              setNotice({ text: message, error: false });
            } catch (error) {
              setNotice({ text: errorMessage(error), error: true });
            }
          },
        )}
      >
        <Field
          label="Full name"
          autoComplete="name"
          registration={register("name")}
          error={errors.name?.message}
        />
        <Field
          label="Email address"
          type="email"
          autoComplete="email"
          registration={register("email")}
          error={errors.email?.message}
        />
        <Field
          label="Phone number"
          type="tel"
          autoComplete="tel"
          registration={register("phone")}
          error={errors.phone?.message}
        />
        <label className="grid gap-1.5 text-sm font-semibold">
          {t("Account type")}
          <select className="field" {...register("accountType")}>
            <option value="DONOR">{t("Blood donor")}</option>
            <option value="PATIENT">{t("Public user")}</option>
          </select>
        </label>
        <Field
          label="Password"
          type="password"
          autoComplete="new-password"
          registration={register("password", {
            onChange: (event) => setStrength(String(event.target.value).length),
          })}
          error={errors.password?.message}
        />
        <div className="grid gap-1 text-xs text-muted-foreground">
          <meter
            className="w-full"
            min={0}
            max={18}
            low={12}
            high={16}
            optimum={18}
            value={Math.min(strength, 18)}
            aria-label={t("Password length indicator")}
          />
          {t(
            strength < 12
              ? "Use at least 12 characters."
              : strength < 16
                ? "Length meets the minimum."
                : "Strong length",
          )}
        </div>
        <Field
          label="Confirm password"
          type="password"
          autoComplete="new-password"
          registration={register("confirm")}
          error={errors.confirm?.message}
        />
        <label className="flex items-start gap-2 text-sm">
          <input
            className="mt-1"
            type="checkbox"
            {...register("consent")}
            aria-invalid={Boolean(errors.consent)}
          />
          <span>
            {t("I accept the")}{" "}
            <Link to="/terms" className="form-link" target="_blank">
              {t("terms of use")}
            </Link>{" "}
            {t("and")}{" "}
            <Link to="/privacy" className="form-link" target="_blank">
              {t("privacy policy")}
            </Link>
            .
          </span>
        </label>
        {errors.consent && (
          <p className="form-error">
            {t(errors.consent.message ?? "Consent is required.")}
          </p>
        )}
        {notice && (
          <p
            role={notice.error ? "alert" : "status"}
            className={notice.error ? "form-error" : "text-sm"}
          >
            {t(notice.text)}
          </p>
        )}
        <Button type="submit" disabled={isSubmitting}>
          {t(isSubmitting ? "Creating account…" : "Create account")}
        </Button>
      </form>
      <Link className="form-link mt-5 inline-block text-sm" to="/login">
        {t("Already registered? Sign in")}
      </Link>
    </Frame>
  );
}

export function RequestLinkPage({ verify = false }: { verify?: boolean }) {
  const { t } = useLocale();
  const [notice, setNotice] = useState<{ text: string; error: boolean }>();
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(emailSchema),
    defaultValues: { email: "" },
  });
  return (
    <Frame
      title={verify ? "Resend email verification" : "Forgot password?"}
      description="We’ll send a link to your registered email address."
    >
      <form
        noValidate
        className="grid gap-4"
        onSubmit={handleSubmit(async (input) => {
          try {
            const { message } = await api<{ message: string }>(
              verify ? "/auth/resend-verification" : "/auth/forgot-password",
              { method: "POST", body: JSON.stringify(input) },
            );
            setNotice({ text: message, error: false });
          } catch (error) {
            setNotice({ text: errorMessage(error), error: true });
          }
        })}
      >
        <Field
          label="Email address"
          type="email"
          autoComplete="email"
          registration={register("email")}
          error={errors.email?.message}
        />
        {notice && (
          <p
            role={notice.error ? "alert" : "status"}
            className={notice.error ? "form-error" : "text-sm"}
          >
            {t(notice.text)}
          </p>
        )}
        <Button type="submit" disabled={isSubmitting}>
          {t(isSubmitting ? "Sending…" : "Send link")}
        </Button>
      </form>
      <Link className="form-link mt-5 inline-block text-sm" to="/login">
        {t("Back to sign in")}
      </Link>
    </Frame>
  );
}

function useLinkToken() {
  const location = useLocation();
  return location.hash.slice(1);
}

export function ConfirmEmailPage() {
  const { t } = useLocale();
  const token = useLinkToken();
  const navigate = useNavigate();
  const [submitting, submit] = useState(false);
  const [error, setError] = useState("");
  return (
    <Frame
      title="Verify your email"
      description="Confirm that this email address belongs to you."
    >
      {error && (
        <p role="alert" className="form-error mb-4">
          {t(error)}
        </p>
      )}
      {token ? (
        <Button
          type="button"
          disabled={submitting}
          onClick={async () => {
            submit(true);
            try {
              await api("/auth/verify-email", {
                method: "POST",
                body: JSON.stringify({ token }),
              });
              navigate("/login", { replace: true });
            } catch (failure) {
              setError(errorMessage(failure));
              submit(false);
            }
          }}
        >
          {t(submitting ? "Verifying…" : "Verify email address")}
        </Button>
      ) : (
        <Link className="form-link" to="/resend-verification">
          {t("Request a verification link")}
        </Link>
      )}
    </Frame>
  );
}

export function ResetPasswordPage() {
  const { t } = useLocale();
  const token = useLinkToken();
  const navigate = useNavigate();
  const [notice, setNotice] = useState("");
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(resetSchema),
    defaultValues: { password: "", confirm: "" },
  });
  return (
    <Frame title="Reset password">
      {token ? (
        <form
          noValidate
          className="grid gap-4"
          onSubmit={handleSubmit(async ({ password }) => {
            try {
              await api("/auth/reset-password", {
                method: "POST",
                body: JSON.stringify({ token, password }),
              });
              navigate("/login", { replace: true });
            } catch (error) {
              setNotice(errorMessage(error));
            }
          })}
        >
          <Field
            label="New password"
            type="password"
            autoComplete="new-password"
            registration={register("password")}
            error={errors.password?.message}
          />
          <Field
            label="Confirm new password"
            type="password"
            autoComplete="new-password"
            registration={register("confirm")}
            error={errors.confirm?.message}
          />
          {notice && (
            <p role="alert" className="form-error">
              {t(notice)}
            </p>
          )}
          <Button type="submit" disabled={isSubmitting}>
            {t(isSubmitting ? "Updating…" : "Reset password")}
          </Button>
        </form>
      ) : (
        <Link className="form-link" to="/forgot-password">
          {t("Request a password reset link")}
        </Link>
      )}
    </Frame>
  );
}

export function ChangePasswordPage() {
  const { t } = useLocale();
  const auth = useSession();
  const navigate = useNavigate();
  const [notice, setNotice] = useState("");
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(changeSchema),
    defaultValues: { currentPassword: "", password: "", confirm: "" },
  });
  return (
    <Frame
      title="Change password"
      description="After saving, sign in again with your new password."
    >
      <form
        noValidate
        className="grid gap-4"
        onSubmit={handleSubmit(async ({ currentPassword, password }) => {
          try {
            await auth.request("/auth/change-password", {
              method: "POST",
              body: JSON.stringify({ currentPassword, password }),
            });
            await auth.signOut();
            navigate("/login", { replace: true });
          } catch (error) {
            setNotice(errorMessage(error));
          }
        })}
      >
        <Field
          label="Current password"
          type="password"
          autoComplete="current-password"
          registration={register("currentPassword")}
          error={errors.currentPassword?.message}
        />
        <Field
          label="New password"
          type="password"
          autoComplete="new-password"
          registration={register("password")}
          error={errors.password?.message}
        />
        <Field
          label="Confirm new password"
          type="password"
          autoComplete="new-password"
          registration={register("confirm")}
          error={errors.confirm?.message}
        />
        {notice && (
          <p role="alert" className="form-error">
            {t(notice)}
          </p>
        )}
        <Button type="submit" disabled={isSubmitting}>
          {t(isSubmitting ? "Saving…" : "Save password")}
        </Button>
      </form>
    </Frame>
  );
}

export function PolicyPage({ privacy = false }: { privacy?: boolean }) {
  const { t } = useLocale();
  return (
    <Frame title={privacy ? "Privacy policy" : "Terms of use"}>
      {privacy ? (
        <p className="leading-relaxed">
          {t(
            "This demonstration stores the account and workflow information you enter, including audit records. Use synthetic names, contact details, and records. Signed-in users can access records that their role and organization permit. The local operator controls the database and its retention.",
          )}
        </p>
      ) : (
        <p className="leading-relaxed">
          {t(
            "Use this demonstration to learn and test blood bank workflows with synthetic data. Clinical decisions require qualified professional review. For a medical emergency, contact local emergency services or your care provider.",
          )}
        </p>
      )}
    </Frame>
  );
}
