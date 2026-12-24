import { useQueryClient } from "@tanstack/react-query";
import { Bell } from "lucide-react";
import { useEffect } from "react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { useSession } from "@/features/auth/session";
import { useLocale } from "@/lib/locale";
import {
  FormAction,
  Notice,
  Panel,
  usePrivateData,
} from "@/features/operations/shared";

interface NotificationList {
  unread: number;
  email: boolean;
  items: {
    id: string;
    title: string;
    message: string;
    readAt: string | null;
    createdAt: string;
  }[];
}

export function NotificationLink() {
  const { session } = useSession();
  const { t } = useLocale();
  const client = useQueryClient();
  const data = usePrivateData<NotificationList>(
    "/notifications",
    Boolean(session),
  );
  const token = session?.accessToken;
  useEffect(() => {
    if (!token) return;
    let active = true;
    let disconnect: (() => void) | undefined;
    void import("socket.io-client").then(({ io }) => {
      if (!active) return;
      const socket = io({ transports: ["websocket"], auth: { token } });
      socket.on(
        "notifications:changed",
        () =>
          void client.invalidateQueries({
            predicate: ({ queryKey }) => queryKey.includes("/notifications"),
          }),
      );
      disconnect = () => {
        socket.disconnect();
      };
    });
    return () => {
      active = false;
      disconnect?.();
    };
  }, [client, token]);
  if (!session) return null;
  const count = data.data?.unread ?? 0;
  return (
    <Button asChild variant="ghost" className="px-2">
      <Link
        to="/notifications"
        aria-label={`${count} ${t("unread notifications")}`}
      >
        <Bell aria-hidden="true" />
        {count > 0 && <span aria-hidden="true">{count}</span>}
      </Link>
    </Button>
  );
}

export function NotificationsPage() {
  const { t, formatDate } = useLocale();
  const notifications = usePrivateData<NotificationList>("/notifications");
  return (
    <main id="main" className="mx-auto grid max-w-3xl gap-5 px-6 py-10">
      <h1 className="text-4xl font-semibold tracking-tight">
        {t("Notifications")}
      </h1>
      <Notice pending={notifications.isPending} error={notifications.error} />
      {notifications.data && (
        <>
          <Panel title="Notification preferences">
            <FormAction
              path="/notifications/preferences"
              method="PUT"
              label="Save preferences"
              values={(data) => ({ email: data.has("email") })}
            >
              <label className="text-sm">
                <input
                  type="checkbox"
                  name="email"
                  defaultChecked={notifications.data.email}
                />{" "}
                {t("Email me about account and workflow activity")}
              </label>
            </FormAction>
          </Panel>
          <Panel title="Notification history">
            {notifications.data.unread > 0 && (
              <FormAction
                path="/notifications/read-all"
                label="Mark all as read"
              />
            )}
            {!notifications.data.items.length && (
              <p className="text-sm text-muted-foreground">
                {t("You have no notifications yet.")}
              </p>
            )}
            {notifications.data.items.map((entry) => (
              <article
                key={entry.id}
                className="grid gap-2 border-t border-border pt-3 text-sm"
              >
                <strong>{t(entry.title)}</strong>
                <p>{t(entry.message)}</p>
                <p className="text-muted-foreground">
                  {formatDate(entry.createdAt)} ·{" "}
                  {t(entry.readAt ? "Read" : "Unread")}
                </p>
                {!entry.readAt && (
                  <FormAction
                    path={`/notifications/${entry.id}/read`}
                    label="Mark as read"
                  />
                )}
              </article>
            ))}
          </Panel>
        </>
      )}
    </main>
  );
}
