import {
  FormAction,
  Input,
  Notice,
  Options,
  Panel,
  usePrivateData,
} from "./shared";
import { useLocale } from "@/lib/locale";

interface Check {
  id: string;
  status: string;
  observedPresent: boolean;
  reason: string;
  reviewReason: string | null;
  unit: { code: string; status: string };
}

const statusLabels: Record<string, string> = {
  ADJUSTMENT_REQUESTED: "Adjustment requested",
  VERIFIED: "Verified",
  APPROVED: "Approved",
  REJECTED: "Rejected",
};

export function ReconciliationBoard({
  root,
  canApprove,
}: {
  root: string;
  canApprove: boolean;
}) {
  const { t } = useLocale();
  const path = `${root}/inventory-checks`;
  const checks = usePrivateData<Check[]>(path);
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Panel title="Physical stock verification">
        <p className="text-sm text-muted-foreground">
          {t(
            "Record whether a unit is physically present. A missing available unit is excluded from allocation while the adjustment is reviewed.",
          )}
        </p>
        <FormAction
          path={path}
          label="Record verification"
          values={(data) => ({
            code: data.get("code"),
            observedPresent: data.get("present") === "true",
            reason: data.get("reason"),
          })}
        >
          <Input name="code" label="Blood unit ID" maxLength={32} />
          <Options
            name="present"
            label="Physical count"
            values={{ true: "Present", false: "Missing" }}
          />
          <Input name="reason" label="Verification reason" maxLength={240} />
        </FormAction>
      </Panel>
      <Panel title="Verification and adjustment history">
        <Notice pending={checks.isPending} error={checks.error} />
        {checks.isSuccess && !checks.data.length && (
          <p className="text-sm text-muted-foreground">
            {t("No stock checks recorded.")}
          </p>
        )}
        {checks.data?.map((entry) => (
          <article
            key={entry.id}
            className="grid gap-2 border-t border-border pt-3 text-sm"
          >
            <strong>
              {entry.unit.code} ·{" "}
              {t(statusLabels[entry.status] ?? entry.status)}
            </strong>
            <p>
              {t(entry.observedPresent ? "Present" : "Missing")} ·{" "}
              {entry.reason}
            </p>
            {entry.reviewReason && (
              <p>
                {t("Review")}: {entry.reviewReason}
              </p>
            )}
            {entry.status === "ADJUSTMENT_REQUESTED" && canApprove && (
              <FormAction
                path={`${path}/${entry.id}/review`}
                label="Review adjustment"
                confirm="Apply the selected adjustment decision?"
                values={(data) => ({
                  approve: data.get("decision") === "approve",
                  reason: data.get("reason"),
                })}
              >
                <Options
                  name="decision"
                  label="Decision"
                  values={{
                    approve: "Approve quarantine",
                    reject: "Reject adjustment",
                  }}
                />
                <Input name="reason" label="Decision reason" maxLength={240} />
              </FormAction>
            )}
          </article>
        ))}
      </Panel>
    </div>
  );
}
