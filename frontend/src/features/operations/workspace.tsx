import { useState } from "react";
import { useSearchParams } from "react-router";
import { Button } from "@/components/ui/button";
import {
  components,
  display,
  FormAction,
  groups,
  Input,
  isoDate,
  Notice,
  Options,
  Panel,
  useBanks,
  usePrivateData,
} from "./shared";
import { ScanQr, UnitQr } from "./qr";
import { CommunityBoard } from "@/features/community/pages";
import { CrossmatchBoard, QualityControl } from "./laboratory";
import { DonorRegistry } from "./donor-registry";
import { ReportsBoard } from "./reports";
import { ReconciliationBoard } from "./reconciliation";
import { useLocale } from "@/lib/locale";
import { ColdChainBoard, CustodyBoard, OverviewBoard } from "./advanced";

interface Booking {
  id: string;
  status: string;
  slot: { startsAt: string };
  donor: { user: { name: string } };
  screenings: { outcome: string }[];
}
interface Unit {
  adjustmentPending?: boolean;
  id: string;
  code: string;
  status: string;
  component: string;
  bloodGroup: string | null;
  storageLocation: string;
  expiresAt: string | null;
}
interface UnitDetail extends Unit {
  donation: { collectionCode: string; collectedAt: string; location: string };
  parent: { code: string } | null;
  components: { code: string; component: string; status: string }[];
  movements: {
    fromStatus: string | null;
    toStatus: string;
    createdAt: string;
  }[];
  labResults?: {
    reference: string;
    outcome: string;
    bloodGroup: string;
    notes: string | null;
    createdAt: string;
  }[];
}
interface Requisition {
  id: string;
  reference: string;
  status: string;
  priority: string;
  component: string;
  bloodGroup: string;
  quantity: number;
  requiredAt: string;
  bank: { name: string };
  hospital: { name: string };
  reservations: { status: string; expiresAt: string; unit: { code: string } }[];
}

function CollectionBoard({
  root,
  administrator,
  canScreen,
}: {
  root: string;
  administrator: boolean;
  canScreen: boolean;
}) {
  const { t, formatDate } = useLocale();
  const appointments = usePrivateData<Booking[]>(`${root}/appointments`);
  const [selected, select] = useState("");
  const booking = appointments.data?.find(
    (appointment) => appointment.id === selected,
  );
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      {administrator && (
        <Panel title="Publish an appointment slot">
          <FormAction
            path={`${root}/appointment-slots`}
            label="Publish slot"
            values={(data) => ({
              startsAt: isoDate(data.get("startsAt")),
              endsAt: isoDate(data.get("endsAt")),
              capacity: Number(data.get("capacity")),
            })}
          >
            <Input type="datetime-local" name="startsAt" label="Starts at" />
            <Input type="datetime-local" name="endsAt" label="Ends at" />
            <Input
              type="number"
              name="capacity"
              label="Capacity"
              min="1"
              max="100"
              defaultValue="1"
            />
          </FormAction>
        </Panel>
      )}
      <Panel title="Donor appointments">
        <Notice error={appointments.error} pending={appointments.isPending} />
        {appointments.isSuccess && !appointments.data.length && (
          <p className="text-sm text-muted-foreground">
            {t("There are no booked appointments.")}
          </p>
        )}
        {appointments.data?.map((entry) => (
          <div
            key={entry.id}
            className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3 text-sm"
          >
            <div>
              <strong>{entry.donor.user.name}</strong>
              <p>
                {formatDate(entry.slot.startsAt)} · {t(display(entry.status))}
              </p>
              {entry.screenings[0] && (
                <p>{t(display(entry.screenings[0].outcome))}</p>
              )}
            </div>
            {entry.status === "BOOKED" && canScreen && (
              <Button variant="outline" onClick={() => select(entry.id)}>
                {t("Open appointment")}
              </Button>
            )}
          </div>
        ))}
      </Panel>
      {booking?.status === "BOOKED" && canScreen && (
        <>
          <Panel
            title={t("Record assessment for {name}", {
              name: booking.donor.user.name,
            })}
          >
            <FormAction
              key={booking.id}
              path={`${root}/appointments/${booking.id}/screening`}
              label="Record assessment"
              values={(data) => ({
                outcome: data.get("outcome"),
                reason: data.get("reason"),
                deferredUntil: isoDate(data.get("deferredUntil")),
              })}
            >
              <Options
                name="outcome"
                label="Staff-recorded decision"
                values={{
                  ELIGIBLE: "Eligible",
                  TEMPORARILY_DEFERRED: "Temporary deferral",
                  PERMANENTLY_DEFERRED: "Permanent deferral",
                }}
              />
              <Input
                name="reason"
                label="Assessment reference or reason"
                maxLength={500}
              />
              <Input
                name="deferredUntil"
                label="Deferral end time, if temporary"
                type="datetime-local"
                required={false}
              />
            </FormAction>
          </Panel>
          {booking.screenings[0]?.outcome === "ELIGIBLE" && (
            <Panel title="Record collection">
              <FormAction
                key={booking.id}
                path={`${root}/appointments/${booking.id}/collect`}
                label="Record collection and quarantine unit"
              >
                <Input
                  name="location"
                  label="Collection location"
                  maxLength={140}
                />
                <Input
                  name="storageLocation"
                  label="Storage location"
                  maxLength={140}
                />
              </FormAction>
            </Panel>
          )}
        </>
      )}
    </div>
  );
}

function DonorDirectory({ root }: { root: string }) {
  const { t } = useLocale();
  const [filters, setFilters] = useState({
    search: "",
    bloodGroup: "",
    city: "",
    available: "",
    sort: "name",
    page: 1,
  });
  const donors = usePrivateData<{
    total: number;
    entries: {
      id: string;
      city: string | null;
      bloodGroup: string | null;
      available: boolean;
      user: { name: string; phone: string };
    }[];
  }>(
    `${root}/donors?${new URLSearchParams(
      Object.fromEntries(
        Object.entries(filters)
          .filter(([, value]) => value !== "")
          .map(([key, value]) => [key, String(value)]),
      ),
    )}`,
  );
  return (
    <Panel title="Donor directory">
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          setFilters({
            search: String(
              new FormData(event.currentTarget).get("search") ?? "",
            ),
            bloodGroup: String(
              new FormData(event.currentTarget).get("bloodGroup") ?? "",
            ),
            city: String(new FormData(event.currentTarget).get("city") ?? ""),
            available: String(
              new FormData(event.currentTarget).get("available") ?? "",
            ),
            sort: String(
              new FormData(event.currentTarget).get("sort") ?? "name",
            ),
            page: 1,
          });
        }}
      >
        <Input
          name="search"
          label="Donor name"
          maxLength={120}
          required={false}
        />
        <Options
          name="bloodGroup"
          label="Blood group"
          values={groups}
          optional="All blood groups"
        />
        <Input name="city" label="City" required={false} maxLength={100} />
        <Options
          name="available"
          label="Availability"
          values={{ true: "Available", false: "Unavailable" }}
          optional="All"
        />
        <Options
          name="sort"
          label="Sort by"
          values={{ name: "Name", city: "City", recent: "Recently updated" }}
        />
        <Button type="submit" variant="outline">
          {t("Search donors")}
        </Button>
      </form>
      <Notice pending={donors.isPending} error={donors.error} />
      {donors.isSuccess && !donors.data.entries.length && (
        <p className="text-sm text-muted-foreground">
          {t("No donors match your search.")}
        </p>
      )}
      {donors.data?.entries.map(({ id, city, user, bloodGroup, available }) => (
        <article key={id} className="border-t border-border pt-3 text-sm">
          <strong>{user.name}</strong>
          <p>{[city, user.phone].filter(Boolean).join(" · ")}</p>
          <p>
            {bloodGroup ? display(bloodGroup) : t("Blood group not recorded")} ·{" "}
            {t(available ? "Available" : "Unavailable")}
          </p>
        </article>
      ))}
      {donors.isSuccess && donors.data.total > 20 && (
        <div className="flex gap-3">
          <Button
            variant="outline"
            disabled={filters.page === 1}
            onClick={() => setFilters({ ...filters, page: filters.page - 1 })}
          >
            {t("Previous")}
          </Button>
          <Button
            variant="outline"
            disabled={filters.page * 20 >= donors.data.total}
            onClick={() => setFilters({ ...filters, page: filters.page + 1 })}
          >
            {t("Next")}
          </Button>
        </div>
      )}
    </Panel>
  );
}

function InventoryBoard({
  root,
  grants,
  administrator,
}: {
  root: string;
  grants: string[];
  administrator: boolean;
}) {
  const { t, formatDate } = useLocale();
  const [parameters, setParameters] = useSearchParams();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("");
  const code = parameters.get("unit") ?? "";
  const inventory = usePrivateData<Unit[]>(
    `${root}/inventory${filter ? `?code=${encodeURIComponent(filter)}` : ""}`,
  );
  const item = usePrivateData<UnitDetail>(
    `${root}/blood-units/${encodeURIComponent(code)}`,
    Boolean(code),
  );
  const canLab = grants.includes("LAB_RESULTS");
  const canRelease = grants.includes("CLINICAL_RELEASE");
  const open = (unit: string) =>
    setParameters((current) => {
      current.set("unit", unit);
      return current;
    });
  const testing =
    item.data && ["QUARANTINED", "UNDER_TESTING"].includes(item.data.status);
  const latestResult = item.data?.labResults?.[0];
  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_1fr]">
      <Panel title="Blood unit inventory">
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            setFilter(search.trim());
          }}
        >
          <label className="grid flex-1 gap-1.5 text-sm font-semibold">
            {t("Unit ID")}
            <input
              className="field"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
          <Button type="submit" variant="outline">
            {t("Search")}
          </Button>
        </form>
        <ScanQr onScan={open} />
        <Notice error={inventory.error} pending={inventory.isPending} />
        {inventory.isSuccess && !inventory.data.length && (
          <p className="text-sm text-muted-foreground">
            {t("No blood units match your search.")}
          </p>
        )}
        {inventory.data?.map((unit) => (
          <div
            key={unit.id}
            className="flex flex-wrap justify-between gap-2 border-t border-border pt-3 text-sm"
          >
            <div>
              <strong>{unit.code}</strong>
              <p>
                {unit.bloodGroup ? `${display(unit.bloodGroup)} · ` : ""}
                {t(display(unit.component))} ·{" "}
                {t(
                  unit.adjustmentPending
                    ? "Adjustment pending"
                    : display(unit.status),
                )}
              </p>
            </div>
            <Button variant="outline" onClick={() => open(unit.code)}>
              {t("Details")}
            </Button>
          </div>
        ))}
      </Panel>
      {code && (
        <Panel title="Unit traceability">
          <Notice error={item.error} pending={item.isPending} />
          {item.data && (
            <div className="grid gap-5 text-sm">
              <div>
                <strong>{item.data.code}</strong>
                <p>
                  {t(
                    item.data.adjustmentPending
                      ? "Adjustment pending"
                      : display(item.data.status),
                  )}{" "}
                  · {t(display(item.data.component))}
                </p>
                <p>
                  {item.data.donation.collectionCode} ·{" "}
                  {formatDate(item.data.donation.collectedAt)}
                </p>
                <p>
                  {t("Storage")} · {item.data.storageLocation}
                </p>
                {item.data.expiresAt && (
                  <p>
                    {t("Expires")} · {formatDate(item.data.expiresAt)}
                  </p>
                )}
              </div>
              <UnitQr key={item.data.code} code={item.data.code} />
              {item.data.parent && (
                <Button
                  variant="outline"
                  onClick={() => open(item.data?.parent?.code ?? "")}
                >
                  {t("Open source unit")}
                </Button>
              )}
              {item.data.components.map((unit) => (
                <Button
                  key={unit.code}
                  variant="outline"
                  onClick={() => open(unit.code)}
                >
                  {t(display(unit.component))} · {unit.code}
                </Button>
              ))}
              {latestResult && (
                <div className="border-t border-border pt-3">
                  <strong>{t("Latest recorded test")}</strong>
                  <p>
                    {display(latestResult.bloodGroup)} ·{" "}
                    {t(display(latestResult.outcome))} ·{" "}
                    {latestResult.reference}
                  </p>
                  {latestResult.notes && <p>{latestResult.notes}</p>}
                </div>
              )}
              {canLab && (
                <QualityControl
                  path={`${root}/blood-units/${code}/quality-control`}
                />
              )}
              {testing && canLab && (
                <FormAction
                  key={`${code}-lab`}
                  path={`${root}/blood-units/${code}/screening-results`}
                  label="Record laboratory result"
                >
                  <Options
                    name="bloodGroup"
                    label="Recorded blood group"
                    values={groups}
                  />
                  <Options
                    name="outcome"
                    label="Recorded screening outcome"
                    values={{
                      CLEARED: "Cleared by laboratory",
                      REJECTED: "Rejected by laboratory",
                    }}
                  />
                  <Input
                    name="reference"
                    label="Lab reference"
                    maxLength={120}
                  />
                  <Input
                    name="notes"
                    label="Notes"
                    required={false}
                    maxLength={500}
                  />
                </FormAction>
              )}
              {testing && canLab && item.data.component === "WHOLE_BLOOD" && (
                <FormAction
                  key={`${code}-prepare`}
                  path={`${root}/blood-units/${code}/components`}
                  label="Prepare component"
                  confirm="Record this component and close the original whole blood unit?"
                  values={(data) => ({
                    reference: data.get("reference"),
                    outputs: [
                      {
                        component: data.get("component"),
                        storageLocation: data.get("storageLocation"),
                      },
                    ],
                  })}
                >
                  <Options
                    name="component"
                    label="Derived component"
                    values={Object.fromEntries(
                      Object.entries(components).filter(
                        ([key]) => key !== "WHOLE_BLOOD",
                      ),
                    )}
                  />
                  <Input
                    name="storageLocation"
                    label="Component storage"
                    maxLength={140}
                  />
                  <Input
                    name="reference"
                    label="Preparation reference"
                    maxLength={120}
                  />
                </FormAction>
              )}
              {item.data.status === "UNDER_TESTING" && canRelease && (
                <FormAction
                  key={`${code}-release`}
                  path={`${root}/blood-units/${code}/release`}
                  label="Authorize release"
                  confirm="Confirm that qualified staff approved this unit for release."
                  values={(data) => ({
                    reference: data.get("reference"),
                    expiresAt: isoDate(data.get("expiresAt")),
                  })}
                >
                  <Input
                    name="reference"
                    label="Approval reference"
                    maxLength={120}
                  />
                  <Input
                    name="expiresAt"
                    label="Staff-approved expiry"
                    type="datetime-local"
                  />
                </FormAction>
              )}
              {canLab &&
                [
                  "QUARANTINED",
                  "UNDER_TESTING",
                  "EXPIRED",
                  "RECALLED",
                  "RETURNED",
                ].includes(item.data.status) && (
                  <FormAction
                    key={`${code}-discard`}
                    path={`${root}/blood-units/${code}/discard`}
                    label="Record disposal"
                    confirm="Record disposal for this unit? This action cannot be undone."
                  >
                    <Input
                      name="reason"
                      label="Disposal reason"
                      maxLength={240}
                    />
                  </FormAction>
                )}
              {administrator &&
                !["DISCARDED", "ISSUED", "IN_TRANSIT"].includes(
                  item.data.status,
                ) && (
                  <FormAction
                    key={`${code}-storage`}
                    path={`${root}/blood-units/${code}/storage`}
                    label="Record storage change"
                  >
                    <Input
                      name="storageLocation"
                      label="New storage location"
                      maxLength={140}
                    />
                    <Input
                      name="reason"
                      label="Reason for storage change"
                      maxLength={240}
                    />
                  </FormAction>
                )}
              {administrator &&
                !["DISCARDED", "RECALLED", "IN_TRANSIT"].includes(
                  item.data.status,
                ) && (
                  <FormAction
                    key={`${code}-recall`}
                    path={`${root}/blood-units/${code}/recall`}
                    label="Record recall"
                    confirm="Recall this unit and notify affected hospital staff?"
                  >
                    <Input
                      name="reason"
                      label="Recall reason"
                      maxLength={240}
                    />
                  </FormAction>
                )}
              <div className="border-t border-border pt-3">
                <strong>{t("Movement history")}</strong>
                <ol className="mt-2 grid gap-1">
                  {item.data.movements.map((event, index) => (
                    <li key={`${event.createdAt}-${index}`}>
                      {t(display(event.toStatus))} ·{" "}
                      {formatDate(event.createdAt)}
                    </li>
                  ))}
                </ol>
              </div>
            </div>
          )}
        </Panel>
      )}
    </div>
  );
}

function RequestsBoard({
  root,
  hospital,
  canIssue,
}: {
  root: string;
  hospital: boolean;
  canIssue: boolean;
}) {
  const { t, formatDate } = useLocale();
  const requests = usePrivateData<Requisition[]>(`${root}/blood-requests`);
  const banks = useBanks();
  const [selected, select] = useState("");
  const entry = requests.data?.find(({ id }) => id === selected);
  const approved =
    entry &&
    [
      "APPROVED",
      "PARTIALLY_RESERVED",
      "RESERVED",
      "PARTIALLY_FULFILLED",
    ].includes(entry.status);
  const early = entry && ["PENDING", "UNDER_REVIEW"].includes(entry.status);
  const cancellable =
    entry &&
    [
      "PENDING",
      "UNDER_REVIEW",
      "APPROVED",
      "PARTIALLY_RESERVED",
      "RESERVED",
    ].includes(entry.status);
  const remaining = entry ? entry.quantity - entry.reservations.length : 0;
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      {hospital && (
        <Panel title="Submit a requisition">
          <Notice error={banks.error} pending={banks.isPending} />
          {banks.data && banks.data.length > 0 && (
            <FormAction
              path={`${root}/blood-requests`}
              label="Submit requisition"
              values={(data) => ({
                ...Object.fromEntries(data),
                requiredAt: isoDate(data.get("requiredAt")),
                quantity: Number(data.get("quantity")),
              })}
            >
              <Options
                name="bankId"
                label="Blood bank"
                values={Object.fromEntries(
                  banks.data.map((bank) => [bank.id, bank.name]),
                )}
              />
              <Input
                name="patientRef"
                label="Internal patient reference"
                maxLength={100}
              />
              <div className="grid gap-3 sm:grid-cols-2">
                <Options
                  name="bloodGroup"
                  label="Requested blood group"
                  values={groups}
                />
                <Options
                  name="component"
                  label="Component"
                  values={components}
                />
                <Input
                  name="quantity"
                  label="Quantity"
                  type="number"
                  min="1"
                  max="100"
                  defaultValue="1"
                />
                <Options
                  name="priority"
                  label="Priority"
                  values={{
                    ROUTINE: "Routine",
                    URGENT: "Urgent",
                    EMERGENCY: "Emergency",
                  }}
                />
              </div>
              <Input
                name="requiredAt"
                label="Required by"
                type="datetime-local"
              />
              <Input
                name="notes"
                label="Supporting notes"
                maxLength={500}
                required={false}
              />
            </FormAction>
          )}
        </Panel>
      )}
      <Panel title={hospital ? "Your requisitions" : "Incoming requisitions"}>
        <Notice error={requests.error} pending={requests.isPending} />
        {requests.isSuccess && !requests.data.length && (
          <p className="text-sm text-muted-foreground">
            {t("There are no requisitions yet.")}
          </p>
        )}
        {requests.data?.map((request) => (
          <div
            key={request.id}
            className="flex flex-wrap items-start justify-between gap-3 border-t border-border pt-3 text-sm"
          >
            <div>
              <strong>{request.reference}</strong>
              <p>
                {(hospital ? request.bank : request.hospital).name} ·{" "}
                {t(display(request.priority))}
              </p>
              <p>
                {request.quantity} × {display(request.bloodGroup)}{" "}
                {t(display(request.component))} · {t(display(request.status))}
              </p>
            </div>
            <Button variant="outline" onClick={() => select(request.id)}>
              {t("View request")}
            </Button>
          </div>
        ))}
      </Panel>
      {entry && (
        <Panel title={entry.reference}>
          <p className="text-sm">
            {t(display(entry.status))} · {t("Required")}{" "}
            {formatDate(entry.requiredAt)}
          </p>
          {entry.reservations.map((reservation) => (
            <p className="text-sm" key={reservation.unit.code}>
              {reservation.unit.code} · {t(display(reservation.status))}
            </p>
          ))}
          {!hospital && early && (
            <FormAction
              key={`${entry.id}-decision`}
              path={`${root}/blood-requests/${entry.id}/decision`}
              label="Save decision"
            >
              <Options
                name="status"
                label="Decision"
                values={
                  entry.status === "PENDING"
                    ? {
                        UNDER_REVIEW: "Under review",
                        APPROVED: "Approve",
                        REJECTED: "Reject",
                      }
                    : { APPROVED: "Approve", REJECTED: "Reject" }
                }
              />
            </FormAction>
          )}
          {!hospital && approved && remaining > 0 && (
            <FormAction
              key={`${entry.id}-reserve`}
              path={`${root}/blood-requests/${entry.id}/reserve`}
              label="Reserve units"
              values={(data) => ({ quantity: Number(data.get("quantity")) })}
            >
              <Input
                name="quantity"
                label="Units to reserve"
                type="number"
                min="1"
                max={String(remaining)}
                defaultValue="1"
              />
            </FormAction>
          )}
          {!hospital &&
            canIssue &&
            entry.reservations.some(({ status }) => status === "ACTIVE") && (
              <FormAction
                key={`${entry.id}-dispatch`}
                path={`${root}/blood-requests/${entry.id}/dispatch`}
                label="Authorize issue and dispatch"
                confirm="Confirm the recorded compatibility and authorization checks for the reserved units."
              >
                <Input
                  name="crossmatchReference"
                  label="Recorded compatibility and approval reference"
                  maxLength={120}
                />
              </FormAction>
            )}
          {hospital &&
            entry.reservations.some(
              ({ status }) => status === "DISPATCHED",
            ) && (
              <FormAction
                key={`${entry.id}-receive`}
                path={`${root}/blood-requests/${entry.id}/receipt`}
                label="Confirm receipt"
                confirm="Confirm that the dispatched units were received."
              />
            )}
          {hospital &&
            entry.reservations.some(({ status }) => status === "RECEIVED") && (
              <FormAction
                key={`${entry.id}-return`}
                path={`${root}/blood-requests/${entry.id}/returns`}
                label="Request return"
              >
                <Options
                  name="code"
                  label="Received blood unit"
                  values={Object.fromEntries(
                    entry.reservations
                      .filter(({ status }) => status === "RECEIVED")
                      .map(({ unit }) => [unit.code, unit.code]),
                  )}
                />
                <Input name="reason" label="Return reason" maxLength={240} />
              </FormAction>
            )}
          {cancellable && (
            <FormAction
              key={`${entry.id}-cancel`}
              path={`${root}/blood-requests/${entry.id}/decision`}
              label="Cancel requisition"
              confirm="Cancel this requisition and release its reservations?"
              values={() => ({ status: "CANCELLED" })}
            />
          )}
        </Panel>
      )}
    </div>
  );
}

export function OperationsWorkspace({
  organizationId,
  role,
  grants,
}: {
  organizationId: string;
  role: string;
  grants: string[];
}) {
  const { t } = useLocale();
  const root = `/organizations/${organizationId}`;
  const [parameters, setParameters] = useSearchParams();
  const hospital = role === "HOSPITAL_STAFF";
  const administrator = role === "BLOOD_BANK_ADMIN";
  const panel = parameters.get("panel") ?? "overview";
  const tabs = hospital
    ? ["overview", "requests", "custody"]
    : administrator
      ? [
          "overview",
          "inventory",
          "appointments",
          "requests",
          "community",
          "custody",
          "cold chain",
        ]
      : ["overview", "inventory", "appointments", "cold chain"];
  if (!hospital && grants.includes("LAB_RESULTS")) tabs.push("crossmatches");
  if (administrator || (!hospital && grants.includes("LAB_RESULTS")))
    tabs.push("reports");
  if (administrator) tabs.push("reconciliation");
  return (
    <section
      className="mb-6 grid gap-5"
      aria-label={t("Organization operations")}
    >
      {tabs.length > 1 && (
        <nav
          aria-label={t("Workspace sections")}
          className="flex flex-wrap gap-2"
        >
          {tabs.map((tab) => (
            <Button
              key={tab}
              variant={panel === tab ? "primary" : "outline"}
              aria-current={panel === tab ? "page" : undefined}
              onClick={() => setParameters({ panel: tab })}
            >
              {t(display(tab))}
            </Button>
          ))}
        </nav>
      )}
      {panel === "overview" && (
        <OverviewBoard root={root} hospital={hospital} />
      )}
      {panel === "inventory" && !hospital && (
        <InventoryBoard
          root={root}
          grants={grants}
          administrator={administrator}
        />
      )}
      {panel === "appointments" && !hospital && (
        <CollectionBoard
          root={root}
          administrator={administrator}
          canScreen={grants.includes("DONOR_SCREEN")}
        />
      )}
      {panel === "requests" && (hospital || administrator) && (
        <RequestsBoard
          root={root}
          hospital={hospital}
          canIssue={grants.includes("CLINICAL_ISSUE")}
        />
      )}
      {panel === "community" && administrator && <CommunityBoard root={root} />}
      {panel === "crossmatches" &&
        !hospital &&
        grants.includes("LAB_RESULTS") && <CrossmatchBoard root={root} />}
      {panel === "reports" &&
        (administrator || (!hospital && grants.includes("LAB_RESULTS"))) && (
          <ReportsBoard
            root={root}
            administrator={administrator}
            laboratory={grants.includes("LAB_RESULTS")}
          />
        )}
      {panel === "reconciliation" && administrator && (
        <ReconciliationBoard
          root={root}
          canApprove={grants.includes("CLINICAL_RELEASE")}
        />
      )}
      {panel === "appointments" && administrator && (
        <DonorDirectory root={root} />
      )}
      {panel === "appointments" && administrator && (
        <DonorRegistry
          root={root}
          canClassify={grants.includes("DONOR_SCREEN")}
        />
      )}
      {panel === "custody" && (hospital || administrator) && (
        <CustodyBoard
          root={root}
          organizationId={organizationId}
          hospital={hospital}
        />
      )}
      {panel === "cold chain" && !hospital && (
        <ColdChainBoard root={root} admin={administrator} />
      )}
    </section>
  );
}
