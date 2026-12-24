import { lazy, Suspense, useState } from "react";
import { Button } from "@/components/ui/button";
import { useLocale } from "@/lib/locale";
import {
  display,
  FormAction,
  Input,
  Notice,
  Options,
  Panel,
  useBanks,
  usePrivateData,
} from "./shared";

interface Transfer {
  id: string;
  reference: string;
  status: string;
  source: { id: string; name: string };
  target: { id: string; name: string };
  unit: { code: string };
}
interface Return {
  id: string;
  status: string;
  reason: string;
  reservation: { unit: { code: string }; request: { reference: string } };
}
interface Reading {
  id: string;
  storage: string;
  celsius: string;
  excursion: boolean | null;
  createdAt: string;
}
interface Analytic {
  days: number;
  stock: {
    status: string;
    bloodGroup: string | null;
    component: string;
    _count: { _all: number };
  }[];
  requests: { status: string; priority: string; _count: { _all: number } }[];
  donations: number;
  expiring: number;
  labSummary: {
    quarantined: number;
    completed: number;
    rejected: number;
    awaitingRelease: number;
  } | null;
  donationTrend: { date: string; count: number }[];
  requestTrend: { date: string; count: number; fulfilled: number }[];
  recentActivity: {
    id: string;
    action: string;
    entityType: string;
    createdAt: string;
  }[];
  forecast: {
    bloodGroup: string;
    component: string;
    available: number;
    estimated: number;
    shortage: number;
  }[];
}

const OverviewChart = lazy(() => import("./overview-chart"));

function downloadCsv(rows: (string | number)[][], name: string) {
  const escape = (value: string | number) => {
    const text = String(value);
    const safe =
      typeof value === "string" && /^[\s]*[=+\-@\t\r]/.test(text)
        ? `'${text}`
        : text;
    return `"${safe.replaceAll('"', '""')}"`;
  };
  const blob = new Blob(
    [rows.map((row) => row.map(escape).join(",")).join("\r\n")],
    { type: "text/csv;charset=utf-8" },
  );
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function OverviewBoard({
  root,
  hospital,
}: {
  root: string;
  hospital: boolean;
}) {
  const { t, formatDate, formatNumber } = useLocale();
  const [days, setDays] = useState(28);
  const data = usePrivateData<Analytic>(`${root}/analytics?days=${days}`);
  const grouped = new Map<string, number>();
  for (const { status, _count } of data.data?.requests ?? [])
    grouped.set(status, (grouped.get(status) ?? 0) + _count._all);
  const chart = [...grouped.entries()].map(([name, count]) => ({
    name: t(display(name)),
    count,
  }));
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      {data.data?.labSummary && (
        <Panel title="Laboratory overview">
          <p className="text-sm">
            {t("Quarantined units")} ·{" "}
            {formatNumber(data.data.labSummary.quarantined)}
          </p>
          <p className="text-sm">
            {t("Recorded laboratory results in period")} ·{" "}
            {formatNumber(data.data.labSummary.completed)}
          </p>
          <p className="text-sm">
            {t("Rejected laboratory results in period")} ·{" "}
            {formatNumber(data.data.labSummary.rejected)}
          </p>
          <p className="text-sm">
            {t("Cleared units awaiting release")} ·{" "}
            {formatNumber(data.data.labSummary.awaitingRelease)}
          </p>
          <p className="text-xs text-muted-foreground">
            {t("Release requires a separate authorized staff decision.")}
          </p>
        </Panel>
      )}
      <Panel title="Recent activity">
        <Notice error={data.error} pending={data.isPending} />
        {data.data && (
          <>
            {!hospital && (
              <p className="text-sm">
                {t("Available units expiring in seven days")}:{" "}
                {formatNumber(data.data.expiring)}
              </p>
            )}
            {data.data.recentActivity.map((event) => (
              <p className="border-t border-border pt-2 text-sm" key={event.id}>
                {t(display(event.action))} · {t(event.entityType)} ·{" "}
                {formatDate(event.createdAt)}
              </p>
            ))}
            {!data.data.recentActivity.length && (
              <p className="text-sm text-muted-foreground">
                {t("No recent activity.")}
              </p>
            )}
          </>
        )}
      </Panel>
      {!hospital && (
        <Panel title="Donation trends">
          <Notice error={data.error} pending={data.isPending} />
          {data.data?.donationTrend.length ? (
            <Suspense fallback={<p role="status">{t("Loading chart…")}</p>}>
              <OverviewChart
                data={data.data.donationTrend.map((row) => ({
                  name: row.date,
                  count: row.count,
                }))}
              />
            </Suspense>
          ) : (
            <p className="text-sm text-muted-foreground">
              {t("No donations in this period.")}
            </p>
          )}
        </Panel>
      )}
      <Panel title="Request fulfilment trends">
        <Notice error={data.error} pending={data.isPending} />
        {data.data?.requestTrend.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr>
                  <th>{t("Date")}</th>
                  <th>{t("Requests")}</th>
                  <th>{t("Fulfilled")}</th>
                </tr>
              </thead>
              <tbody>
                {data.data.requestTrend.map((row) => (
                  <tr key={row.date}>
                    <td>{row.date}</td>
                    <td>{row.count}</td>
                    <td>{row.fulfilled}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-2 text-xs text-muted-foreground">
              {t(
                "Fulfilled counts show the current status of requests created on each date.",
              )}
            </p>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            {t("No requisitions in this period.")}
          </p>
        )}
      </Panel>
      <Panel title="Operational overview">
        <label className="grid gap-1.5 text-sm font-semibold">
          {t("Reporting period")}
          <select
            className="field"
            value={days}
            onChange={(event) => setDays(Number(event.target.value))}
          >
            <option value={7}>{t("Last 7 days")}</option>
            <option value={28}>{t("Last 28 days")}</option>
            <option value={90}>{t("Last 90 days")}</option>
          </select>
        </label>
        <Notice pending={data.isPending} error={data.error} />
        {data.data && (
          <>
            <p className="text-sm">
              {t(hospital ? "Requisitions" : "Collections")} ·{" "}
              {hospital
                ? [...grouped.values()].reduce(
                    (total, count) => total + count,
                    0,
                  )
                : data.data.donations}
            </p>
            {chart.length ? (
              <Suspense fallback={<p role="status">{t("Loading chart…")}</p>}>
                <OverviewChart data={chart} />
              </Suspense>
            ) : (
              <p className="text-sm text-muted-foreground">
                {t("No requisitions in this period.")}
              </p>
            )}
            <Button
              variant="outline"
              onClick={() =>
                downloadCsv(
                  [
                    ["Status", "Requisitions"],
                    ...chart.map(({ name, count }) => [name, count]),
                  ],
                  "bbms-requisitions.csv",
                )
              }
            >
              {t("Export requisitions CSV")}
            </Button>
          </>
        )}
      </Panel>
      {!hospital && (
        <Panel title="Stock and demand estimates">
          <Notice error={data.error} pending={data.isPending} />
          {data.data && (
            <>
              <p className="text-sm text-muted-foreground">
                {t(
                  "Estimated demand for seven days is based on requisition quantities in the selected period.",
                )}
              </p>
              {data.data.forecast.length ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-border">
                        <th className="py-2">{t("Component")}</th>
                        <th>{t("Available")}</th>
                        <th>{t("Est. demand")}</th>
                        <th>{t("Est. shortfall")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.data.forecast.map((entry) => (
                        <tr
                          key={`${entry.bloodGroup}-${entry.component}`}
                          className="border-b border-border"
                        >
                          <td className="py-2">
                            {display(entry.bloodGroup)}{" "}
                            {t(display(entry.component))}
                          </td>
                          <td>{entry.available}</td>
                          <td>{entry.estimated}</td>
                          <td>{entry.shortage}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">
                  {t("No historical demand to estimate.")}
                </p>
              )}
              <Button
                variant="outline"
                onClick={() =>
                  downloadCsv(
                    [
                      ["Status", "Blood group", "Component", "Units"],
                      ...(data.data?.stock ?? []).map(
                        ({ status, bloodGroup, component, _count }) => [
                          display(status),
                          bloodGroup ? display(bloodGroup) : "",
                          display(component),
                          _count._all,
                        ],
                      ),
                    ],
                    "bbms-inventory.csv",
                  )
                }
              >
                {t("Export inventory CSV")}
              </Button>
            </>
          )}
        </Panel>
      )}
    </div>
  );
}

export function CustodyBoard({
  root,
  organizationId,
  hospital,
}: {
  root: string;
  organizationId: string;
  hospital: boolean;
}) {
  const transfers = usePrivateData<Transfer[]>(`${root}/transfers`, !hospital);
  const returns = usePrivateData<Return[]>(`${root}/returns`);
  const banks = useBanks();
  const targets = Object.fromEntries(
    (banks.data ?? [])
      .filter(({ id }) => id !== organizationId)
      .map(({ id, name }) => [id, name]),
  );
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      {!hospital && (
        <Panel title="Inter-bank transfers">
          {Object.keys(targets).length > 0 && (
            <FormAction path={`${root}/transfers`} label="Request transfer">
              <Input
                name="code"
                label="Released blood unit ID"
                maxLength={32}
              />
              <Options
                name="targetId"
                label="Receiving blood bank"
                values={targets}
              />
            </FormAction>
          )}
          <Notice
            pending={transfers.isPending}
            error={transfers.error || banks.error}
          />
          {transfers.isSuccess && !transfers.data.length && (
            <p className="text-sm text-muted-foreground">
              There are no transfers.
            </p>
          )}
          {transfers.data?.map((entry) => {
            const source = entry.source.id === organizationId;
            const actions =
              entry.status === "REQUESTED" && source
                ? ["approve", "reject"]
                : entry.status === "RESERVED" && source
                  ? ["dispatch"]
                  : entry.status === "IN_TRANSIT"
                    ? source
                      ? ["return"]
                      : ["receive"]
                    : [];
            return (
              <article
                key={entry.id}
                className="grid gap-2 border-t border-border pt-3 text-sm"
              >
                <strong>
                  {entry.reference} · {entry.unit.code}
                </strong>
                <p>
                  {entry.source.name} → {entry.target.name}
                </p>
                <p>{display(entry.status)}</p>
                {actions.map((action) => (
                  <FormAction
                    key={action}
                    path={`${root}/transfers/${entry.id}/${action}`}
                    label={display(action)}
                    confirm={`Confirm this transfer action: ${action}?`}
                  >
                    {["receive", "return"].includes(action) && (
                      <Input
                        name="storageLocation"
                        label="Receiving storage location"
                        maxLength={140}
                      />
                    )}
                  </FormAction>
                ))}
              </article>
            );
          })}
        </Panel>
      )}
      <Panel title="Hospital returns">
        <Notice pending={returns.isPending} error={returns.error} />
        {returns.isSuccess && !returns.data.length && (
          <p className="text-sm text-muted-foreground">
            There are no returns. Hospitals can request a return from a received
            requisition.
          </p>
        )}
        {returns.data?.map((entry) => (
          <article
            key={entry.id}
            className="grid gap-2 border-t border-border pt-3 text-sm"
          >
            <strong>
              {entry.reservation.request.reference} ·{" "}
              {entry.reservation.unit.code}
            </strong>
            <p>
              {display(entry.status)} · {entry.reason}
            </p>
            {!hospital && entry.status === "REQUESTED" && (
              <FormAction
                path={`${root}/returns/${entry.id}/decision`}
                label="Save return decision"
              >
                <Options
                  name="status"
                  label="Decision"
                  values={{
                    APPROVED: "Approve return",
                    REJECTED: "Reject return",
                  }}
                />
              </FormAction>
            )}
            {!hospital && entry.status === "APPROVED" && (
              <FormAction
                path={`${root}/returns/${entry.id}/decision`}
                label="Confirm return received"
                confirm="Confirm physical receipt of this unit."
                values={() => ({ status: "RECEIVED" })}
              />
            )}
          </article>
        ))}
      </Panel>
    </div>
  );
}

export function ColdChainBoard({
  root,
  admin,
}: {
  root: string;
  admin: boolean;
}) {
  const { formatDate } = useLocale();
  const readings = usePrivateData<Reading[]>(`${root}/cold-chain`);
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      {admin && (
        <Panel title="Record approved storage limits">
          <FormAction
            path={`${root}/cold-chain/limits`}
            label="Save approved limits"
            values={(data) => ({
              storage: data.get("storage"),
              minimum: Number(data.get("minimum")),
              maximum: Number(data.get("maximum")),
              reference: data.get("reference"),
            })}
          >
            <Input name="storage" label="Storage location" maxLength={140} />
            <Input name="minimum" label="Approved minimum °C" />
            <Input name="maximum" label="Approved maximum °C" />
            <Input
              name="reference"
              label="Approval reference"
              maxLength={120}
            />
          </FormAction>
        </Panel>
      )}
      <Panel title="Temperature readings">
        <FormAction
          path={`${root}/cold-chain/readings`}
          label="Record temperature"
          values={(data) => ({
            storage: data.get("storage"),
            celsius: Number(data.get("celsius")),
          })}
        >
          <Input name="storage" label="Storage location" maxLength={140} />
          <Input name="celsius" label="Recorded temperature °C" />
        </FormAction>
        <Notice pending={readings.isPending} error={readings.error} />
        {readings.isSuccess && !readings.data.length && (
          <p className="text-sm text-muted-foreground">No readings recorded.</p>
        )}
        {readings.data?.map((reading) => (
          <p key={reading.id} className="border-t border-border pt-2 text-sm">
            {reading.storage} · {reading.celsius} °C ·{" "}
            {reading.excursion === null
              ? "No approved limit"
              : reading.excursion
                ? "Excursion recorded"
                : "Within recorded limits"}{" "}
            · {formatDate(reading.createdAt)}
          </p>
        ))}
      </Panel>
    </div>
  );
}
