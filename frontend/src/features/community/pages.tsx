import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { useLocale } from "@/lib/locale";
import { useSession } from "@/features/auth/session";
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
} from "@/features/operations/shared";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/services/api";

interface Camp {
  id: string;
  name: string;
  organizer: string;
  venue: string;
  city: string;
  startsAt: string;
  endsAt: string;
  capacity: number;
  booked: number;
  cancelledAt: string | null;
  organization: { name: string };
}
interface Registration {
  campId: string;
  attendedAt: string | null;
  camp: {
    id: string;
    name: string;
    startsAt: string;
    cancelledAt: string | null;
  };
}
interface ManagedCamp extends Camp {
  registrations: {
    donorId: string;
    attendedAt: string | null;
    donor: { user: { name: string } };
  }[];
}
interface Enquiry {
  id: string;
  bloodGroup: string;
  component: string;
  urgent: boolean;
  status: string;
  response: string | null;
  organization?: { name: string };
}

export function CampsPage() {
  const { formatDate } = useLocale();
  const { session } = useSession();
  const donor = session?.user.role === "DONOR";
  const camps = useQuery({
    queryKey: ["operations", "public-camps"],
    queryFn: () => api<Camp[]>("/camps"),
  });
  const registrations = usePrivateData<Registration[]>(
    "/camps/registrations/mine",
    Boolean(donor),
  );
  return (
    <main
      id="main"
      className="mx-auto grid max-w-6xl gap-6 px-6 py-10 sm:px-10"
    >
      <h1 className="text-4xl font-semibold tracking-tight">Donation camps</h1>
      <Notice pending={camps.isPending} error={camps.error} />
      {camps.isSuccess && !camps.data.length && (
        <p className="text-muted-foreground">No upcoming camps are listed.</p>
      )}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {camps.data?.map((camp) => {
          const registered = registrations.data?.some(
            (entry) => entry.campId === camp.id,
          );
          return (
            <Panel key={camp.id} title={camp.name}>
              <div className="grid gap-1 text-sm">
                <p>
                  {camp.organization.name} · {camp.organizer}
                </p>
                <p>
                  {camp.venue}, {camp.city}
                </p>
                <p>{formatDate(camp.startsAt)}</p>
                <p>{camp.capacity - camp.booked} places open</p>
              </div>
              {donor ? (
                registered ? (
                  <FormAction
                    path={`/camps/${camp.id}/cancel`}
                    label="Cancel registration"
                    confirm="Cancel your camp registration?"
                  />
                ) : (
                  camp.capacity > camp.booked && (
                    <FormAction
                      path={`/camps/${camp.id}/register`}
                      label="Register for camp"
                    />
                  )
                )
              ) : (
                !session && (
                  <Button asChild variant="outline">
                    <Link to="/login">Sign in to register</Link>
                  </Button>
                )
              )}
            </Panel>
          );
        })}
      </div>
      {donor && (
        <Panel title="Your registrations">
          <Notice
            pending={registrations.isPending}
            error={registrations.error}
          />
          {registrations.data?.map(({ camp, attendedAt }) => (
            <p key={camp.id} className="text-sm">
              {camp.name} ·{" "}
              {camp.cancelledAt
                ? "Cancelled"
                : attendedAt
                  ? "Attended"
                  : formatDate(camp.startsAt)}
            </p>
          ))}
          {registrations.isSuccess && !registrations.data.length && (
            <p className="text-sm text-muted-foreground">
              You have no camp registrations.
            </p>
          )}
        </Panel>
      )}
    </main>
  );
}

export function EnquiriesPage() {
  const banks = useBanks();
  const enquiries = usePrivateData<Enquiry[]>("/enquiries/mine");
  return (
    <main id="main" className="mx-auto max-w-6xl px-6 py-10 sm:px-10">
      <h1 className="mb-6 text-4xl font-semibold tracking-tight">
        Blood enquiries
      </h1>
      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="Send a blood enquiry">
          <p className="text-sm text-muted-foreground">
            Ask a verified blood bank about availability. The blood bank will
            confirm stock and next steps.
          </p>
          <Notice error={banks.error} pending={banks.isPending} />
          {banks.data && banks.data.length > 0 && (
            <FormAction
              path="/enquiries"
              label="Send enquiry"
              values={(data) => ({
                ...Object.fromEntries(data),
                urgent: data.has("urgent"),
              })}
            >
              <Options
                name="organizationId"
                label="Blood bank"
                values={Object.fromEntries(
                  banks.data.map(({ id, name }) => [id, name]),
                )}
              />
              <Options name="bloodGroup" label="Blood group" values={groups} />
              <Options name="component" label="Component" values={components} />
              <label className="text-sm">
                <input name="urgent" type="checkbox" /> Urgent enquiry
              </label>
            </FormAction>
          )}
        </Panel>
        <Panel title="Your enquiries">
          <Notice error={enquiries.error} pending={enquiries.isPending} />
          {enquiries.isSuccess && !enquiries.data.length && (
            <p className="text-sm text-muted-foreground">
              You have no enquiries yet.
            </p>
          )}
          {enquiries.data?.map((entry) => (
            <article
              key={entry.id}
              className="border-t border-border pt-3 text-sm"
            >
              <strong>{entry.organization?.name}</strong>
              <p>
                {display(entry.bloodGroup)} · {display(entry.component)} ·{" "}
                {display(entry.status)}
              </p>
              {entry.response && <p className="mt-2">{entry.response}</p>}
            </article>
          ))}
        </Panel>
      </div>
    </main>
  );
}

export function CommunityBoard({ root }: { root: string }) {
  const { formatDate } = useLocale();
  const camps = usePrivateData<ManagedCamp[]>(`${root}/camps`);
  const enquiries = usePrivateData<Enquiry[]>(`${root}/enquiries`);
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Panel title="Publish a donation camp">
        <FormAction
          path={`${root}/camps`}
          label="Publish camp"
          values={(data) => ({
            ...Object.fromEntries(data),
            startsAt: isoDate(data.get("startsAt")),
            endsAt: isoDate(data.get("endsAt")),
            capacity: Number(data.get("capacity")),
          })}
        >
          <Input name="name" label="Camp name" maxLength={140} />
          <Input name="organizer" label="Organizer" maxLength={140} />
          <Input name="venue" label="Venue" maxLength={200} />
          <Input name="city" label="City" maxLength={100} />
          <Input name="startsAt" label="Starts at" type="datetime-local" />
          <Input name="endsAt" label="Ends at" type="datetime-local" />
          <Input
            name="capacity"
            label="Capacity"
            type="number"
            min="1"
            max="1000"
          />
        </FormAction>
      </Panel>
      <Panel title="Blood enquiries">
        <Notice pending={enquiries.isPending} error={enquiries.error} />
        {enquiries.isSuccess && !enquiries.data.length && (
          <p className="text-sm text-muted-foreground">
            There are no enquiries.
          </p>
        )}
        {enquiries.data?.map((entry) => (
          <article
            key={entry.id}
            className="grid gap-2 border-t border-border pt-3 text-sm"
          >
            <strong>
              {entry.urgent ? "Urgent · " : ""}
              {display(entry.bloodGroup)} · {display(entry.component)} ·{" "}
              {display(entry.status)}
            </strong>
            {entry.response && <p>{entry.response}</p>}
            {entry.status !== "CLOSED" && (
              <FormAction
                path={`${root}/enquiries/${entry.id}/respond`}
                label="Send response"
                values={(data) => ({
                  response: data.get("response"),
                  close: data.has("close"),
                })}
              >
                <Input
                  name="response"
                  label="Response to requester"
                  maxLength={500}
                />
                <label>
                  <input name="close" type="checkbox" /> Close this enquiry
                </label>
              </FormAction>
            )}
          </article>
        ))}
      </Panel>
      <Panel title="Camp registrations">
        <Notice pending={camps.isPending} error={camps.error} />
        {camps.isSuccess && !camps.data.length && (
          <p className="text-sm text-muted-foreground">
            No camps have been published.
          </p>
        )}
        {camps.data?.map((camp) => (
          <article
            key={camp.id}
            className="grid gap-2 border-t border-border pt-3 text-sm"
          >
            <strong>{camp.name}</strong>
            <p>
              {formatDate(camp.startsAt)} · {camp.booked}/{camp.capacity}{" "}
              registered ·{" "}
              {camp.registrations.filter(({ attendedAt }) => attendedAt).length}{" "}
              attended
            </p>
            {camp.cancelledAt ? (
              <p>Cancelled</p>
            ) : (
              <>
                <FormAction
                  path={`${root}/camps/${camp.id}/cancel`}
                  label="Cancel camp"
                  confirm="Cancel this camp and notify registered donors?"
                />
                {camp.registrations.map((registration) => (
                  <div className="grid gap-2" key={registration.donorId}>
                    <p>
                      {registration.donor.user.name} ·{" "}
                      {registration.attendedAt ? "Attended" : "Registered"}
                    </p>
                    {!registration.attendedAt &&
                      new Date(camp.startsAt) <= new Date() && (
                        <FormAction
                          path={`${root}/camps/${camp.id}/attendance`}
                          label="Mark attended"
                          values={() => ({ donorId: registration.donorId })}
                        />
                      )}
                  </div>
                ))}
              </>
            )}
          </article>
        ))}
      </Panel>
    </div>
  );
}
