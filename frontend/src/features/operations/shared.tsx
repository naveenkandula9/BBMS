import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { FormEvent, ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { useSession } from "@/features/auth/session";
import { api } from "@/services/api";
import { useLocale } from "@/lib/locale";

export interface Bank {
  id: string;
  name: string;
  city: string;
  address: string;
  phone: string;
  openingHours: string | null;
  latitude: string | null;
  longitude: string | null;
  available: number;
  lastUpdatedAt: string | null;
}

export const groups = {
  A_POS: "A+",
  A_NEG: "A−",
  B_POS: "B+",
  B_NEG: "B−",
  AB_POS: "AB+",
  AB_NEG: "AB−",
  O_POS: "O+",
  O_NEG: "O−",
};
export const components = {
  WHOLE_BLOOD: "Whole blood",
  RED_CELLS: "Red blood cells",
  PLASMA: "Plasma",
  PLATELETS: "Platelets",
  CRYOPRECIPITATE: "Cryoprecipitate",
};
export const display = (value: string) =>
  groups[value as keyof typeof groups] ??
  components[value as keyof typeof components] ??
  value
    .toLowerCase()
    .replaceAll("_", " ")
    .replace(/^./, (first) => first.toUpperCase());

export function useBanks(search = "") {
  return useQuery({
    queryKey: ["banks", search],
    queryFn: () => api<Bank[]>(`/blood-banks${search}`),
  });
}

export function usePrivateData<T>(path: string, enabled = true) {
  const auth = useSession();
  return useQuery({
    queryKey: ["operations", auth.session?.user.id, path],
    queryFn: () => auth.request<T>(path),
    enabled,
  });
}

export function Notice({
  error,
  pending,
}: {
  error?: unknown;
  pending?: boolean;
}) {
  const { t } = useLocale();
  return (
    <>
      {pending && (
        <p role="status" className="text-sm text-muted-foreground">
          {t("Loading…")}
        </p>
      )}
      {Boolean(error) && (
        <p role="alert" className="form-error">
          {t(error instanceof Error ? error.message : "Try again in a moment.")}
        </p>
      )}
    </>
  );
}

export function Panel({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  const { t } = useLocale();
  return (
    <section className="grid gap-4 rounded-2xl border border-border bg-card p-5 sm:p-7">
      <h2 className="text-lg font-semibold">{t(title)}</h2>
      {children}
    </section>
  );
}

export function Input({
  name,
  label,
  type = "text",
  required = true,
  defaultValue,
  min,
  max,
  maxLength,
}: {
  name: string;
  label: string;
  type?: string;
  required?: boolean;
  defaultValue?: string;
  min?: string;
  max?: string;
  maxLength?: number;
}) {
  const { t } = useLocale();
  return (
    <label className="grid gap-1.5 text-sm font-semibold">
      {t(label)}
      <input
        className="field"
        name={name}
        type={type}
        required={required}
        defaultValue={defaultValue}
        min={min}
        max={max}
        maxLength={maxLength}
      />
    </label>
  );
}

export function Options({
  name,
  label,
  values,
  optional,
  defaultValue,
}: {
  name: string;
  label: string;
  values: Record<string, string>;
  optional?: string;
  defaultValue?: string;
}) {
  const { t } = useLocale();
  return (
    <label className="grid gap-1.5 text-sm font-semibold">
      {t(label)}
      <select name={name} className="field" defaultValue={defaultValue}>
        {optional && <option value="">{t(optional)}</option>}
        {Object.entries(values).map(([key, value]) => (
          <option key={key} value={key}>
            {t(value)}
          </option>
        ))}
      </select>
    </label>
  );
}

export function FormAction({
  path,
  method = "POST",
  label,
  children,
  values,
  confirm,
  onSaved,
}: {
  path: string;
  method?: string;
  label: string;
  children?: ReactNode;
  values?: (data: FormData) => unknown;
  confirm?: string;
  onSaved?: () => void;
}) {
  const auth = useSession();
  const { t } = useLocale();
  const client = useQueryClient();
  const action = useMutation({
    mutationFn: (body: unknown) =>
      auth.request(path, { method, body: JSON.stringify(body) }),
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: ["operations"] }),
        client.invalidateQueries({ queryKey: ["banks"] }),
      ]);
      onSaved?.();
    },
  });
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (confirm && !window.confirm(t(confirm))) return;
    const data = new FormData(event.currentTarget);
    action.mutate(values ? values(data) : Object.fromEntries(data));
  }
  return (
    <form className="grid gap-3" onSubmit={submit}>
      {children}
      <Button
        className="justify-self-start"
        type="submit"
        disabled={action.isPending}
      >
        {t(action.isPending ? "Saving…" : label)}
      </Button>
      <Notice error={action.error} />
      {action.isSuccess && (
        <p role="status" className="text-sm" data-connected="true">
          {t("Saved.")}
        </p>
      )}
    </form>
  );
}

export function isoDate(value: FormDataEntryValue | null) {
  return value ? new Date(String(value)).toISOString() : undefined;
}
