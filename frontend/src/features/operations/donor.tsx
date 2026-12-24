import { useState } from "react";
import { Link, useParams } from "react-router";
import { Button } from "@/components/ui/button";
import { Text, useLocale } from "@/lib/locale";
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

interface Profile {
  id: string;
  address: string | null;
  city: string | null;
  available: boolean;
  contactAllowed: boolean;
}
interface Slot {
  id: string;
  capacity: number;
  booked: number;
  startsAt: string;
  endsAt: string;
}
interface Appointment {
  id: string;
  status: string;
  slot: Slot & { campId: string | null; organization: { name: string } };
  screenings: { outcome: string }[];
}
interface Donation {
  id: string;
  collectionCode: string;
  collectedAt: string;
  organization: { name: string };
}

export function DonorPortal() {
  const { formatDate } = useLocale();
  const summary = usePrivateData<{
    donations: number;
    upcoming: {
      slot: { startsAt: string; organization: { name: string } };
    } | null;
    assessment: { outcome: string } | null;
  }>("/donors/me/summary");
  const profile = usePrivateData<Profile>("/donors/me");
  const appointments = usePrivateData<Appointment[]>("/appointments/mine");
  const donations = usePrivateData<Donation[]>("/donations/mine");
  const banks = useBanks();
  const [bankId, selectBank] = useState("");
  const [replacement, selectReplacement] = useState("");
  const slots = usePrivateData<Slot[]>(
    `/blood-banks/${bankId}/appointment-slots`,
    Boolean(bankId),
  );
  const options = Object.fromEntries(
    (slots.data ?? []).map((slot) => [
      slot.id,
      `${formatDate(slot.startsAt)} · ${slot.capacity - slot.booked} open`,
    ]),
  );
  return (
    <main id="main" className="mx-auto max-w-6xl px-6 py-10 sm:px-10">
      <Link className="form-link text-sm" to="/dashboard">
        <Text>Back to dashboard</Text>
      </Link>
      <h1 className="mb-7 mt-4 text-4xl font-semibold tracking-tight">
        <Text>Donor portal</Text>
      </h1>
      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="Donation overview">
          <Notice pending={summary.isPending} error={summary.error} />
          {summary.data && (
            <dl className="grid gap-3 text-sm">
              <div>
                <dt>Total donations</dt>
                <dd className="font-semibold">{summary.data.donations}</dd>
              </div>
              <div>
                <dt>Next appointment</dt>
                <dd>
                  {summary.data.upcoming
                    ? `${formatDate(summary.data.upcoming.slot.startsAt)} · ${summary.data.upcoming.slot.organization.name}`
                    : "No upcoming appointment"}
                </dd>
              </div>
              <div>
                <dt>Recorded eligibility</dt>
                <dd>
                  {summary.data.assessment
                    ? display(summary.data.assessment.outcome)
                    : "No assessment recorded"}
                </dd>
              </div>
            </dl>
          )}
        </Panel>
        <Panel title="Donor profile">
          <Notice pending={profile.isPending} error={profile.error} />
          {profile.data && (
            <FormAction
              path="/donors/me"
              method="PUT"
              label="Save profile"
              values={(data) => ({
                address: data.get("address"),
                city: data.get("city"),
                available: data.has("available"),
                contactAllowed: data.has("contactAllowed"),
              })}
            >
              <Input
                name="address"
                label="Address"
                defaultValue={profile.data.address ?? ""}
                required={false}
                maxLength={280}
              />
              <Input
                name="city"
                label="City"
                defaultValue={profile.data.city ?? ""}
                required={false}
                maxLength={100}
              />
              <label className="text-sm">
                <input
                  name="available"
                  type="checkbox"
                  defaultChecked={profile.data.available}
                />{" "}
                Available for donation enquiries
              </label>
              <label className="text-sm">
                <input
                  name="contactAllowed"
                  type="checkbox"
                  defaultChecked={profile.data.contactAllowed}
                />{" "}
                Consent to donor notifications
              </label>
            </FormAction>
          )}
        </Panel>
        <Panel
          title={replacement ? "Reschedule appointment" : "Book an appointment"}
        >
          <Notice error={banks.error} pending={banks.isPending} />
          <label className="grid gap-1.5 text-sm font-semibold">
            Blood bank
            <select
              className="field"
              value={bankId}
              onChange={(event) => selectBank(event.target.value)}
            >
              <option value="">Select a blood bank</option>
              {banks.data?.map((bank) => (
                <option key={bank.id} value={bank.id}>
                  {bank.name} · {bank.city}
                </option>
              ))}
            </select>
          </label>
          {bankId && <Notice error={slots.error} pending={slots.isPending} />}
          {bankId && slots.isSuccess && !slots.data.length && (
            <p className="text-sm text-muted-foreground">
              This blood bank has no open slots.
            </p>
          )}
          {Object.keys(options).length > 0 && (
            <FormAction
              key={`${bankId}/${replacement}`}
              path={
                replacement
                  ? `/appointments/${replacement}/reschedule`
                  : "/appointments"
              }
              label={replacement ? "Save new slot" : "Book slot"}
              onSaved={() => selectReplacement("")}
            >
              <Options name="slotId" label="Available time" values={options} />
            </FormAction>
          )}
          {replacement && (
            <button
              className="form-link justify-self-start text-sm"
              type="button"
              onClick={() => selectReplacement("")}
            >
              Go back to booking
            </button>
          )}
        </Panel>
        <Panel title="Your appointments">
          <Notice error={appointments.error} pending={appointments.isPending} />
          {appointments.isSuccess && !appointments.data.length && (
            <p className="text-sm text-muted-foreground">
              No appointments yet.
            </p>
          )}
          {appointments.data?.map((appointment) => (
            <div
              className="grid gap-2 border-t border-border pt-3 text-sm"
              key={appointment.id}
            >
              <strong>{appointment.slot.organization.name}</strong>
              <span>
                {formatDate(appointment.slot.startsAt)} ·{" "}
                {display(appointment.status)}
              </span>
              {appointment.screenings[0] && (
                <span>
                  Recorded eligibility ·{" "}
                  {display(appointment.screenings[0].outcome)}
                </span>
              )}
              {appointment.status === "BOOKED" &&
                new Date(appointment.slot.startsAt) > new Date() &&
                (appointment.slot.campId ? (
                  <Link to="/camps" className="form-link">
                    Manage camp registration
                  </Link>
                ) : (
                  <div className="flex flex-wrap items-start gap-3">
                    <button
                      type="button"
                      className="form-link mt-2"
                      onClick={() => selectReplacement(appointment.id)}
                    >
                      Reschedule
                    </button>
                    <FormAction
                      path={`/appointments/${appointment.id}/cancel`}
                      label="Cancel appointment"
                      confirm="Cancel this appointment?"
                    />
                  </div>
                ))}
            </div>
          ))}
        </Panel>
        <Panel title="Donation history">
          <Notice error={donations.error} pending={donations.isPending} />
          {donations.isSuccess && !donations.data.length && (
            <p className="text-sm text-muted-foreground">
              No collections have been recorded.
            </p>
          )}
          {donations.data?.map((donation) => (
            <article
              key={donation.id}
              className="border-t border-border pt-3 text-sm"
            >
              <strong>{donation.organization.name}</strong>
              <p>
                {formatDate(donation.collectedAt)} · {donation.collectionCode}
              </p>
              <Link
                className="form-link"
                to={`/dashboard/donor/certificates/${donation.id}`}
              >
                View donation certificate
              </Link>
            </article>
          ))}
        </Panel>
      </div>
    </main>
  );
}

export function CertificatePage() {
  const { formatDate } = useLocale();
  const { id } = useParams();
  const certificate = usePrivateData<{
    collectionCode: string;
    collectedAt: string;
    organization: { name: string };
    donor: { user: { name: string } };
  }>(`/donations/${id}/certificate`, Boolean(id));
  return (
    <main id="main" className="mx-auto max-w-3xl px-6 py-10">
      <Notice pending={certificate.isPending} error={certificate.error} />
      {certificate.data && (
        <>
          <section className="rounded-2xl border-2 border-border bg-card p-10 text-center">
            <p className="text-sm font-semibold">BBMS demonstration</p>
            <h1 className="my-6 text-4xl font-semibold">
              Donation certificate
            </h1>
            <p>Issued to {certificate.data.donor.user.name}</p>
            <p className="mt-3">
              Collection recorded by {certificate.data.organization.name}
            </p>
            <p>{formatDate(certificate.data.collectedAt)}</p>
            <p className="mt-4 font-mono text-sm">
              {certificate.data.collectionCode}
            </p>
          </section>
          <Button className="mt-4 print:hidden" onClick={() => window.print()}>
            Print or save as PDF
          </Button>
        </>
      )}
    </main>
  );
}
