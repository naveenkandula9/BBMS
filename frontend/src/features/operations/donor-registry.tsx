import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useLocale } from "@/lib/locale";
import {
  display,
  FormAction,
  groups,
  Input,
  Notice,
  Options,
  Panel,
  usePrivateData,
} from "./shared";

interface Donor {
  id: string;
  city: string | null;
  user: { name: string; phone: string };
}
interface RegistryEntry {
  id: string;
  bloodGroup: string;
  city: string | null;
  available: boolean;
  eligible: boolean;
  contactAllowed: boolean;
  classification: string;
  user: { name: string };
}
interface Duplicate {
  left: Donor;
  right: Donor;
  match: string;
  review: { decision: string; reason: string } | null;
}

export function DonorRegistry({
  root,
  canClassify,
}: {
  root: string;
  canClassify: boolean;
}) {
  const { t } = useLocale();
  const [donorSearch, setDonorSearch] = useState("");
  const [donorPage, setDonorPage] = useState(1);
  const [duplicatePage, setDuplicatePage] = useState(1);
  const directory = usePrivateData<{ entries: Donor[]; total: number }>(
    `${root}/donors?${new URLSearchParams({ search: donorSearch, page: String(donorPage) })}`,
  );
  const duplicates = usePrivateData<{
    candidates: Duplicate[];
    hasMore: boolean;
  }>(`${root}/donor-duplicates?page=${duplicatePage}`);
  const [filters, setFilters] = useState("");
  const registry = usePrivateData<{ entries: RegistryEntry[]; total: number }>(
    `${root}/rare-donors${filters}`,
    canClassify,
  );
  const [page, setPage] = useState(1);
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      {canClassify && (
        <Panel title="Rare donor registry">
          <p className="text-sm text-muted-foreground">
            Record a staff-approved classification and its reference for a
            verified donor with a recorded blood group.
          </p>
          <form
            className="grid gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              setDonorSearch(
                String(new FormData(event.currentTarget).get("search") ?? ""),
              );
              setDonorPage(1);
            }}
          >
            <Input
              name="search"
              label="Find donor for classification"
              required={false}
            />
            <Button type="submit" variant="outline">
              Search donors
            </Button>
          </form>
          <Notice pending={directory.isPending} error={directory.error} />
          <ClassificationForm
            key={`${donorSearch}-${donorPage}`}
            root={root}
            donors={directory.data?.entries ?? []}
          />
          {directory.data && directory.data.total > 20 && (
            <div className="flex gap-2">
              <Button
                variant="outline"
                disabled={donorPage === 1}
                onClick={() => setDonorPage(donorPage - 1)}
              >
                Previous
              </Button>
              <Button
                variant="outline"
                disabled={donorPage * 20 >= directory.data.total}
                onClick={() => setDonorPage(donorPage + 1)}
              >
                Next
              </Button>
            </div>
          )}
          <form
            className="grid gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              const data = new FormData(event.currentTarget);
              const query = new URLSearchParams();
              for (const [key, value] of data)
                if (value) query.set(key, String(value));
              query.set("page", "1");
              setPage(1);
              setFilters(`?${query}`);
            }}
          >
            <Options
              name="bloodGroup"
              label="Blood group"
              values={groups}
              optional="All blood groups"
            />
            <Input name="city" label="City" required={false} />
            <Input name="search" label="Donor name" required={false} />
            <Options
              name="available"
              label="Availability"
              values={{ true: "Available", false: "Unavailable" }}
              optional="All"
            />
            <Options
              name="eligible"
              label="Recorded eligibility"
              values={{ true: "Eligible", false: "Not recorded as eligible" }}
              optional="All"
            />
            <Button type="submit">Search</Button>
          </form>
          <Notice pending={registry.isPending} error={registry.error} />
          {registry.data?.entries.map((entry) => (
            <article
              key={entry.id}
              className="grid gap-2 border-t border-border pt-3 text-sm"
            >
              <strong>{entry.user.name}</strong>
              <p>
                {display(entry.bloodGroup)} · {entry.classification} ·{" "}
                {entry.city} ·{" "}
                {entry.eligible
                  ? "Recorded eligible"
                  : "Eligibility not recorded as eligible"}
              </p>
              {entry.available && entry.eligible && entry.contactAllowed && (
                <FormAction
                  path={`${root}/rare-donors/${entry.id}/notify`}
                  label="Send donor enquiry"
                  confirm="Send an enquiry to this consenting donor?"
                />
              )}
            </article>
          ))}
          {registry.data && registry.data.total > 20 && (
            <div className="flex gap-2">
              <Button
                variant="outline"
                disabled={page === 1}
                onClick={() => {
                  const params = new URLSearchParams(filters);
                  params.set("page", String(page - 1));
                  setPage(page - 1);
                  setFilters(`?${params}`);
                }}
              >
                Previous
              </Button>
              <Button
                variant="outline"
                disabled={page * 20 >= registry.data.total}
                onClick={() => {
                  const params = new URLSearchParams(filters);
                  params.set("page", String(page + 1));
                  setPage(page + 1);
                  setFilters(`?${params}`);
                }}
              >
                Next
              </Button>
            </div>
          )}
        </Panel>
      )}
      <Panel title="Possible duplicate donors">
        <Notice pending={duplicates.isPending} error={duplicates.error} />
        {duplicates.data?.candidates.length === 0 && (
          <p className="text-sm">{t("No possible duplicates on this page.")}</p>
        )}
        {duplicatePage === 1000 && duplicates.data?.hasMore && (
          <p className="text-sm">
            {t("More matches exist beyond the review limit.")}
          </p>
        )}
        {duplicates.data?.candidates.map(({ left, right, match, review }) => (
          <article
            key={`${left.id}-${right.id}`}
            className="grid gap-2 border-t border-border pt-3 text-sm"
          >
            <strong>
              {left.user.name} / {right.user.name}
            </strong>
            <p>Match: {display(match)}</p>
            {review && (
              <p>
                Last review: {display(review.decision)} · {review.reason}
              </p>
            )}
            <FormAction
              path={`${root}/donor-duplicates/review`}
              label="Record review"
              values={(data) => ({
                firstId: left.id,
                secondId: right.id,
                decision: data.get("decision"),
                reason: data.get("reason"),
              })}
            >
              <Options
                name="decision"
                label="Review decision"
                values={{
                  POTENTIAL_DUPLICATE: "Potential duplicate",
                  DISTINCT: "Distinct records",
                }}
              />
              <Input name="reason" label="Review reason" maxLength={240} />
            </FormAction>
          </article>
        ))}
        <div className="flex items-center gap-3">
          <Button
            type="button"
            variant="outline"
            disabled={duplicatePage === 1 || duplicates.isPending}
            onClick={() => setDuplicatePage((current) => current - 1)}
          >
            {t("Previous")}
          </Button>
          <span className="text-sm">
            {t("Page")} {duplicatePage}
          </span>
          <Button
            type="button"
            variant="outline"
            disabled={
              duplicatePage >= 1000 ||
              !duplicates.data?.hasMore ||
              duplicates.isPending
            }
            onClick={() => setDuplicatePage((current) => current + 1)}
          >
            {t("Next")}
          </Button>
        </div>
      </Panel>
    </div>
  );
}

function ClassificationForm({
  root,
  donors,
}: {
  root: string;
  donors: Donor[];
}) {
  const [donorId, select] = useState("");
  return (
    <>
      <label className="grid gap-1.5 text-sm font-semibold">
        Donor
        <select
          className="field"
          value={donorId}
          onChange={(event) => select(event.target.value)}
        >
          <option value="">Select a donor</option>
          {donors.map(({ id, user }) => (
            <option key={id} value={id}>
              {user.name}
            </option>
          ))}
        </select>
      </label>
      {donorId && (
        <FormAction
          key={donorId}
          path={`${root}/rare-donors/${donorId}/classifications`}
          label="Record classification"
          values={(data) => ({
            classification: data.get("classification"),
            reference: data.get("reference"),
            active: data.get("active") === "true",
          })}
        >
          <Input
            name="classification"
            label="Approved classification"
            maxLength={120}
          />
          <Input name="reference" label="Approval reference" maxLength={120} />
          <Options
            name="active"
            label="Classification status"
            values={{ true: "Active", false: "Withdrawn" }}
          />
        </FormAction>
      )}
    </>
  );
}
