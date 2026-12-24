import type { Server as HttpServer } from "node:http";
import { Server } from "socket.io";
import type { PrismaClient } from "../../generated/prisma/client.js";
import type { AuthService } from "../auth/service.js";

export function notificationSocket(
  server: HttpServer,
  database: PrismaClient,
  auth: AuthService,
  origin: string,
) {
  const sockets = new Server(server, {
    cors: { origin },
    allowRequest: (request, done) =>
      done(null, request.headers.origin === origin),
    transports: ["websocket"],
  });
  sockets.use(async (socket, next) => {
    const token: unknown = socket.handshake.auth.token;
    if (typeof token !== "string")
      return next(new Error("Authentication required"));
    try {
      await auth.authenticate(`Bearer ${token}`);
      next();
    } catch {
      next(new Error("Authentication required"));
    }
  });
  sockets.on("connection", (socket) => {
    let last = "";
    let checking = false;
    const update = async () => {
      if (checking) return;
      checking = true;
      try {
        const { user } = await auth.authenticate(
          `Bearer ${socket.handshake.auth.token}`,
        );
        const [unread, latest] = await Promise.all([
          database.notification.count({
            where: { userId: user.id, readAt: null },
          }),
          database.notification.findFirst({
            where: { userId: user.id },
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            select: { id: true },
          }),
        ]);
        const version = `${unread}:${latest?.id ?? ""}`;
        if (version !== last) {
          last = version;
          socket.emit("notifications:changed");
        }
      } catch {
        socket.disconnect(true);
      } finally {
        checking = false;
      }
    };
    const timer = setInterval(() => void update(), 5000);
    socket.on("disconnect", () => clearInterval(timer));
    void update();
  });
  return sockets;
}
