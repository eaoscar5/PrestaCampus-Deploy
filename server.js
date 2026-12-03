require("dotenv").config({ quiet: true });
const { createApp } = require("./app");
const { closeSql, sqlTlsPolicy } = require("./connections/sql");
const { closeMongo } = require("./connections/mongo");
const production = process.env.NODE_ENV === "production";
if (production && !process.env.PORT)
  throw new Error("PORT es obligatorio en producción.");
const host = process.env.HOST || (production ? "0.0.0.0" : "127.0.0.1");
const port = Number(process.env.PORT || 3000);
const server = createApp().listen(port, host, () => {
  console.log(`PrestaCampus: http://${host}:${port}`);
  if (sqlTlsPolicy().trustServerCertificate)
    console.log(
      "SQL: cifrado TLS activado; certificado e identidad no validados por la excepción académica explícita.",
    );
  if (!process.env.SESSION_SECRET)
    console.log(
      "Configuración pendiente: copia .env.example a .env. No hay datos simulados en la aplicación.",
    );
});
async function stop() {
  server.close(async () => {
    await Promise.allSettled([closeSql(), closeMongo()]);
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 5000).unref();
}
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
