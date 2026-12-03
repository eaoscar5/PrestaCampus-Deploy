const { AppError } = require("./errors");
function text(value, name, max = 120, required = true) {
  if (
    typeof value !== "string" ||
    (required && !value.trim()) ||
    value.length > max
  ) {
    throw new AppError(
      400,
      `${name}: escribe ${required ? "un valor de 1" : "un texto de 0"} a ${max} caracteres.`,
    );
  }
  return value.trim();
}
function id(value, name = "ID") {
  if (!/^[1-9]\d{0,9}$/.test(String(value)) || Number(value) > 2147483647)
    throw new AppError(400, `${name} inválido.`);
  return Number(value);
}
function date(value) {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
    !Number.isFinite(Date.parse(value)) ||
    new Date(value).toISOString().slice(0, 10) !== value ||
    value < "1900-01-01"
  ) {
    throw new AppError(400, "Selecciona una fecha válida desde 1900.");
  }
  return value;
}
function inspection(body) {
  const estadoGeneral = text(body.estadoGeneral, "Estado general", 40);
  if (
    !["Buen estado", "Con observaciones", "Requiere reparación"].includes(
      estadoGeneral,
    )
  )
    throw new AppError(400, "Estado general inválido.");
  const revision = body.revision;
  if (
    !revision ||
    typeof revision !== "object" ||
    Array.isArray(revision) ||
    Object.keys(revision).length > 12
  )
    throw new AppError(400, "La revisión debe contener como máximo 12 campos.");
  const clean = {};
  for (const [key, value] of Object.entries(revision)) {
    if (
      !/^[a-zA-ZáéíóúñÁÉÍÓÚÑ][a-zA-Z0-9áéíóúñÁÉÍÓÚÑ _-]{0,39}$/.test(key) ||
      ["__proto__", "constructor", "prototype"].includes(key)
    )
      throw new AppError(400, "Nombre de campo de revisión inválido.");
    clean[key] = text(value, `Revisión: ${key}`, 200);
  }
  return {
    equipoId: id(body.equipoId, "Equipo"),
    fecha: date(body.fecha),
    estadoGeneral,
    revision: clean,
    observaciones: text(body.observaciones ?? "", "Observaciones", 1000, false),
  };
}
module.exports = { text, id, date, inspection };
