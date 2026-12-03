const express = require("express");
const session = require("express-session");
const helmet = require("helmet");
const path = require("node:path");
const { randomBytes } = require("node:crypto");
const { createApi } = require("./routes/api");
const { createSqlRepository } = require("./repositories/sql");
const { createMongoRepository } = require("./repositories/mongo");
const { sqlTlsPolicy } = require("./connections/sql");

const localOrigins = [
  "http://127.0.0.1:3000",
  "http://localhost:3000",
  "http://127.0.0.1:3001",
  "http://localhost:3001",
];

function configuredOrigins(value) {
  return [...new Set(
    String(value || "")
      .split(",")
      .map((origin) => origin.trim())
      .filter(Boolean)
      .map((origin) => {
        const parsed = new URL(origin);
        if (
          parsed.origin !== origin ||
          !["http:", "https:"].includes(parsed.protocol)
        )
          throw new Error(
            "CORS_ORIGINS debe contener solo orígenes HTTP(S) exactos.",
          );
        return origin;
      }),
  )];
}

function cookieSameSite(value) {
  const sameSite = String(value || "strict").toLowerCase();
  if (!["strict", "lax", "none"].includes(sameSite))
    throw new Error("COOKIE_SAME_SITE debe ser strict, lax o none.");
  return sameSite;
}

function createApp(options = {}) {
  // Validar antes de abrir el servidor, aunque SQL conecte de forma diferida.
  sqlTlsPolicy();
  const app = express();
  const production = process.env.NODE_ENV === "production";
  const secret = options.sessionSecret || process.env.SESSION_SECRET;
  if (secret && secret.length < 32)
    throw new Error("SESSION_SECRET necesita al menos 32 caracteres.");
  if (production && !secret)
    throw new Error(
      "Configura SESSION_SECRET antes de ejecutar en producción.",
    );
  const secure = process.env.COOKIE_SECURE === "true";
  const sameSite = cookieSameSite(process.env.COOKIE_SAME_SITE);
  if (production && !secure)
    throw new Error("En producción se requieren HTTPS y COOKIE_SECURE=true.");
  if (sameSite === "none" && !secure)
    throw new Error("COOKIE_SAME_SITE=none requiere COOKIE_SECURE=true.");
  if (production && sameSite !== "none")
    throw new Error("En esta publicación pública se requiere COOKIE_SAME_SITE=none.");
  const trustProxy = Number(process.env.TRUST_PROXY || 0);
  if (!Number.isInteger(trustProxy) || trustProxy < 0)
    throw new Error("TRUST_PROXY debe ser un entero no negativo.");
  if (production && trustProxy !== 1)
    throw new Error("En Render configura TRUST_PROXY=1.");
  const origins = configuredOrigins(process.env.CORS_ORIGINS);
  if (production && !origins.length)
    throw new Error("Configura CORS_ORIGINS con el origen exacto de Firebase.");
  const allowedOrigins = origins.length ? origins : localOrigins;
  app.set("trust proxy", trustProxy);
  app.set("secureCookie", secure);
  app.set("cookieSameSite", sameSite);
  app.disable("x-powered-by");
  app.use(
    helmet({
      strictTransportSecurity: production ? undefined : false,
      contentSecurityPolicy: {
        directives: {
          "script-src": ["'self'"],
          "style-src": ["'self'"],
          "img-src": ["'self'", "data:"],
          "upgrade-insecure-requests": production ? [] : null,
        },
      },
    }),
  );
  app.get("/health", (_req, res) => res.status(204).end());
  app.use((req, res, next) => {
    const origin = req.get("Origin");
    if (!origin) return next();
    if (!allowedOrigins.includes(origin))
      return res.status(403).json({ error: "Origen no autorizado." });
    res.set({
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Credentials": "true",
      "Access-Control-Allow-Methods": "GET, HEAD, POST, PUT, DELETE, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, X-CSRF-Token",
      Vary: "Origin",
    });
    if (req.method === "OPTIONS") return res.status(204).end();
    next();
  });
  app.use(express.json({ limit: "24kb" }));
  app.use(
    session({
      name: "prestacampus.sid",
      secret: secret || randomBytes(48).toString("hex"),
      resave: false,
      saveUninitialized: false,
      cookie: {
        httpOnly: true,
        sameSite,
        secure,
        maxAge: 2 * 60 * 60 * 1000,
      },
    }),
  );
  const configured = [
    "SQL_SERVER",
    "SQL_DATABASE",
    "SQL_USER",
    "SQL_PASSWORD",
    "MONGODB_URI",
    "SESSION_SECRET",
  ].every((key) => process.env[key]);
  app.use(
    "/api",
    createApi({
      sqlRepo: options.sqlRepo || createSqlRepository(),
      mongoRepo: options.mongoRepo || createMongoRepository(),
      configured: options.configured ?? configured,
      preview: !!options.preview,
    }),
  );
  // Conserva el flujo local de desarrollo; en Render solo se expone la API.
  if (!production) app.use(express.static(path.join(__dirname, "public")));
  app.use((req, res) => res.status(404).json({ error: "Ruta no encontrada." }));
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    let status = error.status || 500;
    let message =
      status < 500 || status === 503
        ? error.message
        : "No fue posible completar la operación. Revisa la conexión y vuelve a intentar.";
    if (
      error.number === 2601 ||
      error.number === 2627 ||
      error.code === 11000
    ) {
      status = 409;
      message = "El nombre, código o préstamo activo ya existe.";
    }
    if (error.number === 547) {
      status = 409;
      message =
        "La operación tiene registros relacionados: verifica la categoría, los equipos y los préstamos.";
    }
    if (error.number === 1205) {
      status = 409;
      message =
        "Otra operación utilizó ese equipo. Actualiza e intenta de nuevo.";
    }
    if (error.type === "entity.parse.failed") {
      status = 400;
      message = "El cuerpo JSON no es válido.";
    }
    // No imprimir objetos del driver, URI, consultas con parámetros ni credenciales.
    if (status >= 500)
      console.error(
        `[PrestaCampus] Operación fallida (${status}). Verifica la configuración y el acceso cloud.`,
      );
    res.status(status).json({ error: message });
  });
  return app;
}
module.exports = { createApp, configuredOrigins, cookieSameSite };
