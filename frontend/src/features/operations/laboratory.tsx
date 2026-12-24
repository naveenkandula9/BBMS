import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useLocale } from "@/lib/locale";
import {
  display,
  FormAction,
  Input,
  Notice,
  Options,
  Panel,
  usePrivateData,
} from "./shared";

interface Review {
  id: string;
  checkName?: string;
  outcome: string;
  reference: string;
  notes?: string;
  createdAt: string;
}
interface Reservation {
  id: string;
  status: string;
  expiresAt: string;
  unit: { code: string };
  request: { reference: string };
  crossmatches: { outcome: string }[];
}

function ReviewFields() {
  return (
    <>
      <Options
        name="outcome"
        label="Recorded decision"
        values={{ ACCEPTED: "Accepted", REJECTED: "Rejected" }}
      />
      <Input name="reference" label="Laboratory reference" maxLength={120} />
      <Input name="notes" label="Notes" required={false} maxLength={500} />
    </>
  );
}

function History({ entries }: { entries: Review[] }) {
  const { formatDate } = useLocale();
  if (!entries.length)
    return (
      <p className="text-sm text-muted-foreground">No results recorded.</p>
    );
  return (
    <ol className="grid gap-3 text-sm">
      {entries.map((entry) => (
        <li key={entry.id} className="border-t border-border pt-3">
          <p>
            {entry.checkName && `${entry.checkName} · `}
            <strong>{display(entry.outcome)}</strong> · {entry.reference}
          </p>
          <p>{formatDate(entry.createdAt)}</p>
          {entry.notes && <p>{entry.notes}</p>}
        </li>
      ))}
    </ol>
  );
}

export function QualityControl({ path }: { path: string }) {
  const history = usePrivateData<Review[]>(path);
  return (
    <section className="grid gap-3 border-t border-border pt-4">
      <h3 className="font-semibold">Quality control</h3>
      <FormAction path={path} label="Record quality control">
        <Input name="checkName" label="Check name" maxLength={120} />
        <ReviewFields />
      </FormAction>
      <Notice error={history.error} pending={history.isPending} />
      {history.data && <History entries={history.data} />}
    </section>
  );
}

export function CrossmatchBoard({ root }: { root: string }) {
  const path = `${root}/laboratory/crossmatches`;
  const [id, select] = useState("");
  const queue = usePrivateData<Reservation[]>(path);
  const history = usePrivateData<Review[]>(`${path}/${id}`, Boolean(id));
  const selected = queue.data?.find((reservation) => reservation.id === id);
  const active =
    selected?.status === "ACTIVE" && new Date(selected.expiresAt) > new Date();
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Panel title="Crossmatch work queue">
        <Notice pending={queue.isPending} error={queue.error} />
        {queue.isSuccess && !queue.data.length && (
          <p className="text-sm text-muted-foreground">
            No reservations to review.
          </p>
        )}
        {queue.data?.map((reservation) => (
          <div
            key={reservation.id}
            className="flex flex-wrap justify-between gap-2 border-t border-border pt-3"
          >
            <div>
              <strong>{reservation.unit.code}</strong>
              <p className="text-sm">
                {reservation.request.reference} · {display(reservation.status)}
                {reservation.crossmatches[0] &&
                  ` · ${display(reservation.crossmatches[0].outcome)}`}
              </p>
            </div>
            <Button variant="outline" onClick={() => select(reservation.id)}>
              View crossmatch history
            </Button>
          </div>
        ))}
      </Panel>
      {selected && (
        <Panel title="Crossmatch history">
          <Notice pending={history.isPending} error={history.error} />
          {history.data && <History entries={history.data} />}
          {active && (
            <FormAction
              key={id}
              path={`${path}/${id}`}
              label="Record crossmatch"
            >
              <ReviewFields />
            </FormAction>
          )}
        </Panel>
      )}
    </div>
  );
}
