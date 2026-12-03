const { MongoClient } = require("mongodb");
const { AppError } = require("../lib/errors");
let clientPromise;
function mongoConfig(env = process.env) {
  if (!env.MONGODB_URI)
    throw new AppError(
      503,
      "MongoDB Atlas pendiente de configuración. Consulta el README.",
    );
  if ((env.MONGODB_DATABASE || "prestacampus") !== "prestacampus")
    throw new AppError(
      503,
      "La base lógica de MongoDB debe llamarse prestacampus.",
    );
  if (!env.MONGODB_URI.startsWith("mongodb+srv://"))
    throw new AppError(503, "Utiliza la URI SRV segura de MongoDB Atlas.");
  // Prohibir excepciones TLS incluso cuando se agreguen a la URI.
  const parameters = new URL(env.MONGODB_URI).searchParams;
  for (const [key, value] of parameters) {
    if (
      (["tls", "ssl"].includes(key.toLowerCase()) &&
        value.toLowerCase() === "false") ||
      ([
        "tlsinsecure",
        "tlsallowinvalidcertificates",
        "tlsallowinvalidhostnames",
      ].includes(key.toLowerCase()) &&
        value.toLowerCase() !== "false")
    )
      throw new AppError(
        503,
        "La conexión Atlas debe validar TLS y sus certificados.",
      );
  }
  return { uri: env.MONGODB_URI, database: "prestacampus" };
}
async function getMongo() {
  const config = mongoConfig();
  if (!clientPromise)
    clientPromise = new MongoClient(config.uri, {
      serverSelectionTimeoutMS: 10000,
      tls: true,
      tlsAllowInvalidCertificates: false,
      tlsAllowInvalidHostnames: false,
    })
      .connect()
      .catch((error) => {
        clientPromise = undefined;
        throw error;
      });
  return (await clientPromise).db(config.database);
}
async function getInspections() {
  return (await getMongo()).collection("inspecciones");
}
async function closeMongo() {
  if (clientPromise) {
    await (await clientPromise).close();
    clientPromise = undefined;
  }
}
module.exports = { mongoConfig, getMongo, getInspections, closeMongo };
