import { Droplet, MapPin, Phone, Search } from "lucide-react";
import { lazy, Suspense, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { useSession } from "@/features/auth/session";
import { Button } from "@/components/ui/button";
import { useLocale } from "@/lib/locale";
import {
  components,
  groups,
  Input,
  Notice,
  Options,
  useBanks,
  type Bank,
} from "./shared";

const BankMap = lazy(() => import("./bank-map"));

function distance(bank: Bank, latitude: number, longitude: number) {
  if (bank.latitude === null || bank.longitude === null) return undefined;
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const otherLat = Number(bank.latitude);
  const otherLong = Number(bank.longitude);
  const sum =
    Math.sin(radians(otherLat - latitude) / 2) ** 2 +
    Math.cos(radians(latitude)) *
      Math.cos(radians(otherLat)) *
      Math.sin(radians(otherLong - longitude) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(Math.min(sum, 1)));
}

export function FinderPage() {
  const { t, formatDate } = useLocale();
  const [filters, setFilters] = useSearchParams();
  const { session } = useSession();
  const search = filters.toString();
  const banks = useBanks(search ? `?${search}` : "");
  const [view, setView] = useState<"list" | "map">("list");
  const [position, setPosition] = useState<GeolocationCoordinates>();
  const [locationError, setLocationError] = useState("");
  const [locationPending, setLocationPending] = useState(false);
  const entries = (banks.data ?? []).map((bank) => ({
    bank,
    distance: position
      ? distance(bank, position.latitude, position.longitude)
      : undefined,
  }));
  if (position)
    entries.sort(
      (left, right) =>
        (left.distance ?? Infinity) - (right.distance ?? Infinity),
    );
  return (
    <main id="main" className="mx-auto max-w-6xl px-6 py-10 sm:px-10 sm:py-14">
      <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">
        {t("Find blood")}
      </h1>
      <p className="mb-7 mt-3 max-w-xl text-muted-foreground">
        {t(
          "Search verified blood banks. Reported stock is subject to confirmation and clinical verification.",
        )}
      </p>
      <form
        className="mb-7 grid gap-4 rounded-2xl border border-border bg-card p-5 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1fr_auto] lg:items-end"
        onSubmit={(event) => {
          event.preventDefault();
          const parameters = new URLSearchParams();
          for (const [key, value] of new FormData(event.currentTarget))
            if (String(value).trim()) parameters.set(key, String(value));
          setFilters(parameters);
        }}
      >
        <Options
          name="bloodGroup"
          label="Blood group"
          values={groups}
          optional="All blood groups"
          defaultValue={filters.get("bloodGroup") ?? ""}
        />
        <Options
          name="component"
          label="Component"
          values={components}
          optional="All components"
          defaultValue={filters.get("component") ?? ""}
        />
        <Input
          name="city"
          label="City"
          required={false}
          defaultValue={filters.get("city") ?? ""}
        />
        <Button type="submit">
          <Search aria-hidden="true" /> {t("Search")}
        </Button>
      </form>
      <div
        className="mb-5 flex flex-wrap items-center gap-2"
        aria-label="Search display options"
      >
        <Button
          variant={view === "list" ? "primary" : "outline"}
          aria-pressed={view === "list"}
          onClick={() => setView("list")}
        >
          List
        </Button>
        <Button
          variant={view === "map" ? "primary" : "outline"}
          aria-pressed={view === "map"}
          onClick={() => setView("map")}
        >
          Map
        </Button>
        <Button asChild variant="outline">
          <Link
            to={session ? "/enquiries" : "/login"}
            state={session ? undefined : { next: "/enquiries" }}
          >
            {t("Blood enquiries")}
          </Link>
        </Button>
        {navigator.geolocation && (
          <Button
            variant="outline"
            disabled={locationPending}
            onClick={() => {
              setLocationError("");
              setLocationPending(true);
              navigator.geolocation.getCurrentPosition(
                ({ coords }) => {
                  setPosition(coords);
                  setLocationPending(false);
                },
                () => {
                  setLocationError(
                    "Location is unavailable. You can search by city.",
                  );
                  setLocationPending(false);
                },
                { timeout: 8000, maximumAge: 60_000 },
              );
            }}
          >
            <MapPin aria-hidden="true" />
            {t(locationPending ? "Locating…" : "Use my location")}
          </Button>
        )}
        {locationError && (
          <p role="alert" className="form-error">
            {t(locationError)}
          </p>
        )}
      </div>
      <Notice error={banks.error} pending={banks.isPending} />
      {banks.isSuccess && !banks.data.length && (
        <p className="text-muted-foreground">
          {t("No verified blood banks match these filters.")}
        </p>
      )}
      {view === "map" && banks.isSuccess && entries.length > 0 && (
        <Suspense fallback={<p role="status">Loading map…</p>}>
          <BankMap banks={entries.map(({ bank }) => bank)} />
        </Suspense>
      )}
      {view === "list" && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {entries.map(({ bank, distance }) => (
            <article
              key={bank.id}
              className="grid gap-3 rounded-2xl border border-border bg-card p-5"
            >
              <h2 className="text-lg font-semibold">{bank.name}</h2>
              <p className="flex items-start gap-2 text-sm text-muted-foreground">
                <MapPin
                  size={16}
                  className="mt-0.5 shrink-0"
                  aria-hidden="true"
                />
                <span>
                  {bank.address}, {bank.city}
                  {distance !== undefined && (
                    <span className="block">{distance.toFixed(1)} km away</span>
                  )}
                </span>
              </p>
              <p className="flex items-center gap-2 text-sm font-semibold">
                <Droplet
                  className="text-primary"
                  size={16}
                  aria-hidden="true"
                />
                {bank.available} reported available{" "}
                {bank.available === 1 ? "unit" : "units"}
              </p>
              {bank.lastUpdatedAt && (
                <p className="text-xs text-muted-foreground">
                  Stock updated {formatDate(bank.lastUpdatedAt)}
                </p>
              )}
              {bank.openingHours && (
                <p className="text-sm text-muted-foreground">
                  {bank.openingHours}
                </p>
              )}
              <a
                className="form-link flex items-center gap-2 text-sm"
                href={`tel:${bank.phone.replace(/[^+\d]/g, "")}`}
              >
                <Phone size={15} aria-hidden="true" />
                {bank.phone}
              </a>
            </article>
          ))}
        </div>
      )}
    </main>
  );
}
