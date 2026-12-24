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
} from "@/features/operations/shared";

interface Organization {
  id: string;
  name: string;
  license: string;
  city: string;
  kind: string;
  status: string;
}
interface Member {
  id: string;
  role: string;
  user: { id: string; name: string; email: string };
  grants: { permission: string }[];
}
interface Stats {
  organizations: { kind: string; status: string; _count: { _all: number } }[];
  donors: number;
  available: number;
  requests: { status: string; _count: { _all: number } }[];
}
interface Audit {
  id: string;
  action: string;
  entityType: string;
  requestId: string;
  createdAt: string;
}
interface Settings {
  reservationMinutes: number;
  lowStockThreshold: number;
}

const permissions = {
  DONOR_SCREEN: "Donor screening and collection",
  LAB_RESULTS: "Laboratory results",
  CLINICAL_RELEASE: "Clinical release",
  CLINICAL_ISSUE: "Clinical issue",
};

export function PlatformBoards() {
  const { formatDate } = useLocale();
  const [selected, select] = useState("");
  const stats = usePrivateData<Stats>("/analytics/platform");
  const banks = usePrivateData<Organization[]>("/organizations/admin");
  const staff = usePrivateData<Member[]>(
    `/organizations/${selected}/staff`,
    Boolean(selected),
  );
  const audit = usePrivateData<Audit[]>("/audit-logs");
  const settings = usePrivateData<Settings>("/settings");
  const organization = banks.data?.find(({ id }) => id === selected);
  return (
    <div className="mt-6 grid gap-5 lg:grid-cols-2">
      <Panel title="Platform activity">
        <Notice error={stats.error} pending={stats.isPending} />
        {stats.data && (
          <div className="grid gap-2 text-sm">
            {stats.data.organizations.map((item) => (
              <p key={`${item.kind}-${item.status}`}>
                {display(item.kind)} · {display(item.status)} ·{" "}
                {item._count._all}
              </p>
            ))}
            <p>Registered donors · {stats.data.donors}</p>
            <p>Reported available units · {stats.data.available}</p>
            {stats.data.requests.map((item) => (
              <p key={item.status}>
                Requisitions · {display(item.status)} · {item._count._all}
              </p>
            ))}
          </div>
        )}
      </Panel>
      <Panel title="Organizations">
        <Notice error={banks.error} pending={banks.isPending} />
        {banks.data?.map((entry) => (
          <article
            key={entry.id}
            className="flex flex-wrap justify-between gap-2 border-t border-border pt-3 text-sm"
          >
            <div>
              <strong>{entry.name}</strong>
              <p>
                {entry.city} · {entry.license} · {display(entry.status)}
              </p>
            </div>
            <Button variant="outline" onClick={() => select(entry.id)}>
              Manage
            </Button>
          </article>
        ))}
      </Panel>
      {organization && (
        <Panel title={organization.name}>
          <FormAction
            path={`/organizations/${organization.id}/status`}
            label={
              organization.status === "VERIFIED"
                ? "Suspend organization"
                : "Verify organization"
            }
            confirm="Confirm this change to the organization’s verification status."
            values={() => ({
              status:
                organization.status === "VERIFIED" ? "SUSPENDED" : "VERIFIED",
            })}
          />
          {organization.status === "VERIFIED" && (
            <FormAction
              path={`/organizations/${organization.id}/staff`}
              label="Assign staff"
            >
              <Input name="email" label="Verified account email" type="email" />
              <Options
                name="role"
                label="Organization role"
                values={
                  organization.kind === "HOSPITAL"
                    ? { HOSPITAL_STAFF: "Hospital staff" }
                    : {
                        BLOOD_BANK_ADMIN: "Blood bank administrator",
                        LAB_TECHNICIAN: "Laboratory technician",
                      }
                }
              />
            </FormAction>
          )}
          <Notice error={staff.error} pending={staff.isPending} />
          {staff.data?.map((member) => (
            <article
              key={member.id}
              className="grid gap-2 border-t border-border pt-3 text-sm"
            >
              <p>
                <strong>{member.user.name}</strong> · {display(member.role)}
              </p>
              <p>{member.user.email}</p>
              {organization.kind === "BLOOD_BANK" &&
                organization.status === "VERIFIED" && (
                  <FormAction
                    path={`/organizations/${organization.id}/staff/${member.id}/permissions`}
                    method="PUT"
                    label="Save permission"
                    confirm="Confirm the staff member’s authorization for this permission."
                    values={(data) => ({
                      permission: data.get("permission"),
                      granted: data.get("action") === "grant",
                    })}
                  >
                    <p>
                      Assigned permissions ·{" "}
                      {member.grants
                        .map(
                          ({ permission }) =>
                            permissions[permission as keyof typeof permissions],
                        )
                        .join(", ") || "None"}
                    </p>
                    <Options
                      name="permission"
                      label="Permission"
                      values={permissions}
                    />
                    <Options
                      name="action"
                      label="Action"
                      values={{ grant: "Grant", revoke: "Revoke" }}
                    />
                  </FormAction>
                )}
            </article>
          ))}
        </Panel>
      )}
      <Panel title="Recent audit activity">
        <Notice error={audit.error} pending={audit.isPending} />
        {audit.isSuccess && !audit.data.length && (
          <p className="text-sm text-muted-foreground">
            No audit entries are available.
          </p>
        )}
        {audit.data?.slice(0, 20).map((entry) => (
          <article
            key={entry.id}
            className="border-t border-border pt-2 text-sm"
          >
            <strong>{display(entry.action)}</strong>
            <p>
              {entry.entityType} · {formatDate(entry.createdAt)}
            </p>
          </article>
        ))}
      </Panel>
      <Panel title="Platform settings">
        <Notice error={settings.error} pending={settings.isPending} />
        {settings.data && (
          <FormAction
            path="/settings"
            method="PUT"
            label="Save settings"
            values={(data) => ({
              reservationMinutes: Number(data.get("reservationMinutes")),
              lowStockThreshold: Number(data.get("lowStockThreshold")),
            })}
          >
            <Input
              name="reservationMinutes"
              label="Reservation duration in minutes"
              type="number"
              min="1"
              max="1440"
              defaultValue={String(settings.data.reservationMinutes)}
            />
            <Input
              name="lowStockThreshold"
              label="Bank-wide low-stock alert threshold (0 disables alerts)"
              type="number"
              min="0"
              max="1000"
              defaultValue={String(settings.data.lowStockThreshold)}
            />
          </FormAction>
        )}
      </Panel>
    </div>
  );
}
