import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, ChevronRight, ShieldCheck } from "lucide-react";
import { useState, type FormEvent, type ReactNode } from "react";
import { Link, useParams } from "react-router";
import { Button } from "@/components/ui/button";
import { useSession } from "@/features/auth/session";
import { Text } from "@/lib/locale";
import { OperationsWorkspace } from "@/features/operations/workspace";
import { PlatformBoards } from "./platform";
import {
  FormAction,
  Input,
  usePrivateData,
} from "@/features/operations/shared";

interface Organization {
  id: string;
  name: string;
  kind: "BLOOD_BANK" | "HOSPITAL";
  status: "PENDING" | "VERIFIED" | "SUSPENDED";
  city: string;
}

interface Membership {
  role: string;
  organization: Organization;
  grants: { permission: string }[];
}

interface TeamMember {
  id: string;
  role: string;
  user: { id: string; name: string; email: string };
  grants: { permission: string }[];
}

const label = (value: string) =>
  value
    .toLowerCase()
    .replaceAll("_", " ")
    .replace(/^./, (letter) => letter.toUpperCase());

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-border bg-card p-5 sm:p-7">
      <h2 className="mb-4 text-lg font-semibold">
        <Text>{title}</Text>
      </h2>
      {children}
    </section>
  );
}

function ErrorNotice({ error }: { error: unknown }) {
  return error ? (
    <p role="alert" className="form-error my-2">
      {error instanceof Error ? error.message : "Try again in a moment."}
    </p>
  ) : null;
}

export function Dashboard() {
  const { session, request } = useSession();
  const user = session?.user;
  const client = useQueryClient();
  const memberships = useQuery({
    queryKey: ["organizations", user?.id],
    queryFn: () => request<Membership[]>("/organizations/mine"),
    enabled: Boolean(user),
  });
  const platformAdmin = user?.role === "SUPER_ADMIN";
  const pending = useQuery({
    queryKey: ["pending-organizations", user?.id],
    queryFn: () => request<Organization[]>("/organizations/pending"),
    enabled: platformAdmin,
  });
  const verify = useMutation({
    mutationFn: (id: string) =>
      request(`/organizations/${id}/status`, {
        method: "POST",
        body: JSON.stringify({ status: "VERIFIED" }),
      }),
    onSuccess: () =>
      client.invalidateQueries({ queryKey: ["pending-organizations"] }),
  });

  return (
    <main
      id="main"
      className="mx-auto w-full max-w-6xl px-6 py-10 sm:px-10 sm:py-14"
    >
      <div className="mb-8 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-4xl font-semibold tracking-tight">
            <Text>
              {platformAdmin ? "Platform administration" : "Your dashboard"}
            </Text>
          </h1>
          <p className="mt-2 text-muted-foreground">
            {user?.name} · {user?.email}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline">
            <Link to="/settings/profile">
              <Text>Edit profile</Text>
            </Link>
          </Button>
          <Button asChild variant="outline">
            <Link to="/settings/password">
              <Text>Change password</Text>
            </Link>
          </Button>
        </div>
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Your organizations">
          {memberships.isPending && (
            <p role="status" className="text-sm">
              Loading organizations…
            </p>
          )}
          <ErrorNotice error={memberships.error} />
          {memberships.isSuccess && !memberships.data.length && (
            <p className="mb-4 text-sm text-muted-foreground">
              You have no organization memberships.
            </p>
          )}
          {memberships.data?.map(({ organization, role }) => (
            <Link
              key={organization.id}
              to={`/dashboard/organizations/${organization.id}`}
              className="flex items-center gap-3 border-b border-border py-3 hover:text-primary"
            >
              <Building2 className="shrink-0" size={20} aria-hidden="true" />
              <span className="flex-1">
                <span className="block font-semibold">{organization.name}</span>
                <span className="block text-sm text-muted-foreground">
                  {label(role)} · {label(organization.status)}
                </span>
              </span>
              <ChevronRight size={18} aria-hidden="true" />
            </Link>
          ))}
          {!platformAdmin && (
            <Button asChild variant="outline" className="mt-4">
              <Link to="/dashboard/organizations/apply">
                <Text>Register an organization</Text>
              </Link>
            </Button>
          )}
        </Panel>
        {platformAdmin ? (
          <Panel title="Pending verifications">
            {pending.isPending && (
              <p role="status" className="text-sm">
                Loading applications…
              </p>
            )}
            <ErrorNotice error={pending.error || verify.error} />
            {pending.isSuccess && !pending.data.length && (
              <p className="text-sm text-muted-foreground">
                There are no pending applications.
              </p>
            )}
            {pending.data?.map((organization) => (
              <div
                key={organization.id}
                className="flex flex-wrap items-center justify-between gap-3 border-b border-border py-3"
              >
                <span>
                  <strong>{organization.name}</strong>
                  <span className="block text-sm text-muted-foreground">
                    {label(organization.kind)} · {organization.city}
                  </span>
                </span>
                <Button
                  variant="outline"
                  disabled={verify.isPending}
                  onClick={() => {
                    if (window.confirm(`Verify ${organization.name}?`))
                      verify.mutate(organization.id);
                  }}
                >
                  <ShieldCheck aria-hidden="true" /> Verify
                </Button>
              </div>
            ))}
          </Panel>
        ) : (
          <Panel title="Your account">
            <dl className="grid gap-3 text-sm">
              <div>
                <dt className="text-muted-foreground">Account type</dt>
                <dd>{label(user?.role ?? "PATIENT")}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Phone</dt>
                <dd>{user?.phone}</dd>
              </div>
            </dl>
            {user?.role === "DONOR" && (
              <Button asChild className="mt-4">
                <Link to="/dashboard/donor">Open donor portal</Link>
              </Button>
            )}
            {user?.role === "PATIENT" && !memberships.data?.length && (
              <div className="mt-4 flex flex-wrap gap-2">
                <Button asChild>
                  <Link to="/find-blood">
                    <Text>Find blood</Text>
                  </Link>
                </Button>
                <Button asChild variant="outline">
                  <Link to="/enquiries">
                    <Text>Blood enquiries</Text>
                  </Link>
                </Button>
              </div>
            )}
          </Panel>
        )}
      </div>
      {platformAdmin && <PlatformBoards />}
    </main>
  );
}

export function ProfilePage() {
  const profile = usePrivateData<{
    name: string;
    phone: string;
    email: string;
  }>("/auth/me");
  return (
    <main id="main" className="mx-auto max-w-lg px-6 py-10">
      <h1 className="mb-6 text-4xl font-semibold tracking-tight">
        Edit profile
      </h1>
      <Panel title="Contact details">
        {profile.isPending && <p role="status">Loading profile…</p>}
        <ErrorNotice error={profile.error} />
        {profile.data && (
          <FormAction path="/users/me" method="PUT" label="Save profile">
            <Input
              name="name"
              label="Full name"
              defaultValue={profile.data.name}
              maxLength={120}
            />
            <Input
              name="phone"
              label="Phone number"
              defaultValue={profile.data.phone}
              maxLength={32}
            />
            <p className="text-sm text-muted-foreground">
              {profile.data.email}
            </p>
          </FormAction>
        )}
      </Panel>
    </main>
  );
}

export function ApplyOrganization() {
  const { request } = useSession();
  const client = useQueryClient();
  const apply = useMutation({
    mutationFn: (input: FormData) =>
      request<Organization>("/organizations", {
        method: "POST",
        body: JSON.stringify(Object.fromEntries(input)),
      }),
    onSuccess: () => client.invalidateQueries({ queryKey: ["organizations"] }),
  });
  return (
    <main id="main" className="mx-auto max-w-2xl px-6 py-10">
      <Link className="form-link text-sm" to="/dashboard">
        Back to dashboard
      </Link>
      <h1 className="my-5 text-3xl font-semibold">Register an organization</h1>
      <Panel title="Organization details">
        {apply.isSuccess ? (
          <p role="status">{apply.data.name} was submitted for verification.</p>
        ) : (
          <form
            className="grid gap-4"
            onSubmit={(event: FormEvent<HTMLFormElement>) => {
              event.preventDefault();
              apply.mutate(new FormData(event.currentTarget));
            }}
          >
            <label className="grid gap-1.5 text-sm font-semibold">
              Organization type
              <select name="kind" className="field">
                <option value="BLOOD_BANK">Blood bank</option>
                <option value="HOSPITAL">Hospital</option>
              </select>
            </label>
            {(
              [
                ["name", "Organization name", 140],
                ["license", "License or registration number", 100],
                ["address", "Address", 280],
                ["city", "City", 100],
                ["phone", "Contact phone", 32],
              ] as const
            ).map(([name, title, max]) => (
              <label key={name} className="grid gap-1.5 text-sm font-semibold">
                {title}
                <input className="field" name={name} maxLength={max} required />
              </label>
            ))}
            <ErrorNotice error={apply.error} />
            <Button type="submit" disabled={apply.isPending}>
              Submit for verification
            </Button>
          </form>
        )}
      </Panel>
    </main>
  );
}

export function OrganizationWorkspace() {
  const { id } = useParams();
  const { request, session } = useSession();
  const client = useQueryClient();
  const memberships = useQuery({
    queryKey: ["organizations", session?.user.id],
    queryFn: () => request<Membership[]>("/organizations/mine"),
  });
  const membership = memberships.data?.find(
    (entry) => entry.organization.id === id,
  );
  const canManage =
    membership?.role === "BLOOD_BANK_ADMIN" &&
    membership.organization.status === "VERIFIED";
  const team = useQuery({
    queryKey: ["team", id, session?.user.id],
    queryFn: () => request<TeamMember[]>(`/organizations/${id}/staff`),
    enabled: canManage,
  });
  const [email, setEmail] = useState("");
  const assign = useMutation({
    mutationFn: () =>
      request(`/organizations/${id}/staff`, {
        method: "POST",
        body: JSON.stringify({ email, role: "LAB_TECHNICIAN" }),
      }),
    onSuccess: () => {
      setEmail("");
      void client.invalidateQueries({ queryKey: ["team", id] });
    },
  });
  return (
    <main id="main" className="mx-auto max-w-6xl px-6 py-10 sm:px-10">
      <Link className="form-link text-sm" to="/dashboard">
        Back to dashboard
      </Link>
      {memberships.isPending && (
        <p role="status" className="my-4">
          Loading organization…
        </p>
      )}
      <ErrorNotice error={memberships.error} />
      {memberships.isSuccess && !membership && (
        <p className="my-4">Organization access is unavailable.</p>
      )}
      {membership && (
        <>
          <h1 className="mt-4 text-4xl font-semibold tracking-tight">
            {membership.organization.name}
          </h1>
          <p className="mb-6 mt-2 text-muted-foreground">
            {label(membership.role)} · {label(membership.organization.status)}
          </p>
        </>
      )}
      {membership?.organization.status === "VERIFIED" && (
        <OperationsWorkspace
          organizationId={membership.organization.id}
          role={membership.role}
          grants={membership.grants.map(({ permission }) => permission)}
        />
      )}
      {canManage && (
        <Panel title="Staff accounts">
          <form
            className="mb-4 flex flex-wrap items-end gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              assign.mutate();
            }}
          >
            <label className="grid flex-1 gap-1.5 text-sm font-semibold">
              Verified lab technician email
              <input
                className="field"
                value={email}
                type="email"
                onChange={(event) => setEmail(event.target.value)}
                required
              />
            </label>
            <Button type="submit" disabled={assign.isPending}>
              Add technician
            </Button>
          </form>
          <ErrorNotice error={team.error || assign.error} />
          {team.isPending && <p role="status">Loading staff…</p>}
          {team.data?.map((member) => (
            <div
              key={member.id}
              className="flex flex-wrap items-center justify-between gap-2 border-b border-border py-3 text-sm"
            >
              <span>
                <strong>{member.user.name}</strong> · {member.user.email}
              </span>
              <span className="text-muted-foreground">
                {label(member.role)}
              </span>
            </div>
          ))}
        </Panel>
      )}
    </main>
  );
}
