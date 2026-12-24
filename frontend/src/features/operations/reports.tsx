import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { useSession } from "@/features/auth/session";
import { useLocale } from "@/lib/locale";
import { Input, Notice, Options, Panel } from "./shared";

export function ReportsBoard({
  root,
  administrator,
  laboratory,
}: {
  root: string;
  administrator: boolean;
  laboratory: boolean;
}) {
  const { t } = useLocale();
  const { request } = useSession();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>();
  const [now] = useState(() => new Date().toISOString().slice(0, 10));
  const kinds = {
    ...(administrator
      ? {
          inventory: "Blood inventory",
          donors: "Donor records",
          donations: "Donation history",
          requests: "Blood requests",
          camps: "Donation camps",
          wastage: "Expired and discarded units",
          performance: "Blood bank performance",
          movements: "Inventory movements",
          reconciliation: "Inventory reconciliation",
        }
      : {}),
    ...(laboratory ? { laboratory: "Laboratory records" } : {}),
  };
  async function download(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const kind = String(form.get("kind"));
    const format = String(form.get("format"));
    const query = new URLSearchParams({
      from: String(form.get("from")),
      to: String(form.get("to")),
      format,
    });
    setPending(true);
    setError(undefined);
    try {
      const data = await request<Blob>(`${root}/reports/${kind}?${query}`, {
        headers: { Accept: format === "pdf" ? "application/pdf" : "text/csv" },
      });
      const url = URL.createObjectURL(data);
      const link = document.createElement("a");
      link.href = url;
      link.download = `bbms-${kind}.${format}`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (failure) {
      setError(failure);
    } finally {
      setPending(false);
    }
  }
  return (
    <Panel title="Reports">
      <form className="grid gap-3" onSubmit={download}>
        <Options name="kind" label="Report" values={kinds} />
        <Input name="from" label="From date" type="date" defaultValue={now} />
        <Input name="to" label="Through date" type="date" defaultValue={now} />
        <p className="text-sm text-muted-foreground">
          {t(
            "Inventory is a current snapshot; date filters apply to other reports.",
          )}
        </p>
        <Options
          name="format"
          label="Format"
          values={{ pdf: "PDF", csv: "CSV" }}
        />
        <Button type="submit" disabled={pending}>
          {t(pending ? "Generating…" : "Download report")}
        </Button>
        <Notice error={error} />
      </form>
    </Panel>
  );
}
