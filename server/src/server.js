const dotenv = require("dotenv");
dotenv.config();
const mongoose = require("mongoose");
const http = require("http");

const { app } = require("./app");
const { connectDB } = require("./config/db");
const { initSocket } = require("./config/socket");

const DEFAULT_PORT = 5000;
const PORT = Number(process.env.PORT || DEFAULT_PORT);
const HOST = process.env.HOST || "0.0.0.0";
const SHUTDOWN_TIMEOUT_MS = Number(process.env.SHUTDOWN_TIMEOUT_MS || 10000);

const startServer = async () => {
  await connectDB();
  if (mongoose.connection.readyState === 1) {
    console.log("MongoDB connected successfully");
  } else {
    console.warn("MongoDB connection is not ready");
  }

  const server = http.createServer(app);
  const io = initSocket(server);

  // Export io for other modules if needed
  app.set("io", io);

  server.on("error", (error) => {
    console.error("Server startup error:", error);
    process.exit(1);
  });

  server.listen(PORT, HOST, () => {
    console.log(`Server running on http://${HOST}:${PORT}`);
  });

  let isShuttingDown = false;
  const gracefulShutdown = async (signal) => {
    if (isShuttingDown) return;
    isShuttingDown = true;
    console.log(`Received ${signal}. Starting graceful shutdown...`);

    const forceTimer = setTimeout(() => {
      console.error("Graceful shutdown timed out. Forcing exit.");
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS);
    forceTimer.unref();

    try {
      await new Promise((resolve) => {
        io.close(() => resolve());
      });

      await new Promise((resolve, reject) => {
        server.close((err) => {
          if (err && err.code !== "ERR_SERVER_NOT_RUNNING") return reject(err);
          resolve();
        });
      });

      if (mongoose.connection.readyState !== 0) {
        await mongoose.connection.close(false);
      }

      console.log("Graceful shutdown complete.");
      clearTimeout(forceTimer);
      process.exit(0);
    } catch (err) {
      console.error("Error during graceful shutdown:", err);
      clearTimeout(forceTimer);
      process.exit(1);
    }
  };

  process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));
  process.on("SIGINT", () => gracefulShutdown("SIGINT"));
};

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
