const { Server } = require("socket.io");
const jwt = require("jsonwebtoken");
const { isOriginAllowed } = require("./cors");
const { findUserById } = require("../utils/findUserById");

const initSocket = (httpServer) => {
  const io = new Server(httpServer, {
    cors: {
      origin: (origin, callback) => {
        if (isOriginAllowed(origin)) {
          return callback(null, true);
        }
        return callback(new Error("Not allowed by CORS"));
      },
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
      credentials: true,
    },
  });

  // Require valid JWT authentication for all Socket.IO connections
  io.use(async (socket, next) => {
    try {
      const authHeader = socket.handshake.headers?.authorization || "";
      const bearerToken = authHeader.startsWith("Bearer ")
        ? authHeader.split(" ")[1]
        : null;
      const token =
        socket.handshake.auth?.token ||
        bearerToken ||
        socket.handshake.query?.token;

      if (!token) {
        return next(new Error("Authentication error: Missing token"));
      }

      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      if (!decoded?.id || !decoded?.model) {
        return next(new Error("Authentication error: Invalid token payload"));
      }

      const user = await findUserById(decoded.id, decoded.model);
      if (!user) {
        return next(new Error("Authentication error: User not found"));
      }
      if (user.isSuspended) {
        return next(new Error("Authentication error: Account is suspended"));
      }

      socket.user = {
        id: String(user._id),
        role: user.role,
        model: decoded.model,
      };
      return next();
    } catch (_err) {
      return next(new Error("Authentication error: Invalid token"));
    }
  });

  io.on("connection", (socket) => {
    if (socket.user) {
      socket.join(String(socket.user.id));
      socket.join(`role:${socket.user.role}`);
    }

    // Only allow clients to join their own authenticated user room
    socket.on("join", (userId) => {
      if (!socket.user || !userId) return;
      if (String(userId) !== String(socket.user.id)) {
        socket.emit("error", {
          message: "Forbidden: cannot join another user's room",
        });
        return;
      }
      socket.join(String(socket.user.id));
    });
  });

  return io;
};

module.exports = { initSocket };
