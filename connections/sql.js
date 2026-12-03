const sql = require("mssql");
const fs = require("node:fs");
const path = require("node:path");
const net = require("node:net");
const { X509Certificate } = require("node:crypto");
const { AppError } = require("../lib/errors");
let poolPromise;
function sqlTlsPolicy(env = process.env) {
  const trustServerCertificate = env.SQL_TRUST_SERVER_CERTIFICATE === "true";
  if (trustServerCertificate && env.ACADEMIC_DEMO_MODE !== "true") {
    throw new AppError(
      503,
      "SQL_TRUST_SERVER_CERTIFICATE=true requiere ACADEMIC_DEMO_MODE=true. La excepción no está habilitada.",
    );
  }
  if (env.NODE_TLS_REJECT_UNAUTHORIZED === "0") {
    throw new AppError(
      503,
      "Retira NODE_TLS_REJECT_UNAUTHORIZED=0. La excepción local debe limitarse a SQL_TRUST_SERVER_CERTIFICATE.",
    );
  }
  return { encrypt: true, trustServerCertificate, minVersion: "TLSv1.2" };
}
function sqlTlsDescription(config) {
  return config.options.trustServerCertificate
    ? "SQL TLS: cifrado activado (TLS 1.2 o superior); certificado e identidad NO validados, excepción académica explícita."
    : "SQL TLS: cifrado activado (TLS 1.2 o superior); validación del certificado activada.";
}
function validHostname(value) {
  return (
    typeof value === "string" &&
    value.length <= 253 &&
    (net.isIP(value) !== 0 ||
      value
        .split(".")
        .every((label) =>
          /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$/.test(label),
        ))
  );
}
function trustedCaFile(filename) {
  try {
    const pem = fs.readFileSync(
      path.resolve(__dirname, "..", filename),
      "utf8",
    );
    const certificates = pem.match(
      /-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g,
    );
    if (
      !certificates?.length ||
      /PRIVATE KEY/.test(pem) ||
      certificates.some((cert) => !new X509Certificate(cert).ca)
    )
      throw new Error();
    return pem;
  } catch {
    throw new AppError(
      503,
      "SQL_CA_FILE debe apuntar a un PEM de CA confiables, sin claves privadas. Ruta y contenido omitidos.",
    );
  }
}
function sqlConfig(env = process.env) {
  const tlsPolicy = sqlTlsPolicy(env);
  if (
    !["SQL_SERVER", "SQL_DATABASE", "SQL_USER", "SQL_PASSWORD"].every(
      (key) => env[key],
    )
  )
    throw new AppError(
      503,
      "SQL Server pendiente de configuración. Consulta el README.",
    );
  if (
    ["master", "tempdb", "model", "msdb"].includes(
      env.SQL_DATABASE.toLowerCase(),
    )
  )
    throw new AppError(503, "Configura una base exclusiva para PrestaCampus.");
  if (!validHostname(env.SQL_SERVER))
    throw new AppError(
      503,
      "SQL_SERVER debe contener solo el hostname o IP del panel, sin protocolo, puerto ni instancia.",
    );
  const portText = env.SQL_PORT || "1433";
  const port = Number(portText);
  if (
    !/^\d+$/.test(portText) ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535
  )
    throw new AppError(
      503,
      "SQL_PORT debe ser un puerto entero entre 1 y 65535.",
    );
  if (
    env.SQL_DATABASE !== env.SQL_DATABASE.trim() ||
    env.SQL_DATABASE.length > 128
  )
    throw new AppError(
      503,
      "SQL_DATABASE contiene espacios externos o excede 128 caracteres.",
    );
  if (
    env.SQL_TLS_SERVER_NAME &&
    (!validHostname(env.SQL_TLS_SERVER_NAME) ||
      net.isIP(env.SQL_TLS_SERVER_NAME))
  )
    throw new AppError(
      503,
      "SQL_TLS_SERVER_NAME debe ser un nombre DNS exacto confirmado por el proveedor, sin comodines.",
    );
  return {
    server: env.SQL_SERVER,
    port,
    database: env.SQL_DATABASE,
    user: env.SQL_USER,
    password: env.SQL_PASSWORD,
    options: {
      encrypt: tlsPolicy.encrypt,
      trustServerCertificate: tlsPolicy.trustServerCertificate,
      enableArithAbort: true,
      fallbackToDefaultDb: false,
      appName: "PrestaCampus",
      // No se deduce esta identidad del certificado recibido. Solo del proveedor.
      ...(env.SQL_TLS_SERVER_NAME
        ? { serverName: env.SQL_TLS_SERVER_NAME }
        : {}),
      cryptoCredentialsDetails: {
        minVersion: tlsPolicy.minVersion,
        // La CA queda aislada al cliente SQL; no cambia la confianza global.
        ...(env.SQL_CA_FILE ? { ca: trustedCaFile(env.SQL_CA_FILE) } : {}),
      },
    },
    pool: { max: 5, min: 0, idleTimeoutMillis: 30000 },
    connectionTimeout: 10000,
    requestTimeout: 15000,
  };
}
async function getSql() {
  if (!poolPromise) {
    const pool = new sql.ConnectionPool(sqlConfig());
    pool.on("error", () => {
      console.error("[PrestaCampus] SQL Server perdió una conexión del pool.");
    });
    poolPromise = pool.connect().catch((error) => {
      poolPromise = undefined;
      throw error;
    });
  }
  return poolPromise;
}
async function closeSql() {
  if (poolPromise) {
    const pool = await poolPromise;
    await pool.close();
    poolPromise = undefined;
  }
}
module.exports = {
  sql,
  sqlTlsPolicy,
  sqlTlsDescription,
  sqlConfig,
  getSql,
  closeSql,
};
