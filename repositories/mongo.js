const { ObjectId } = require("mongodb");
const { getInspections } = require("../connections/mongo");
const { AppError } = require("../lib/errors");
function objectId(id) {
  if (!/^[0-9a-f]{24}$/i.test(String(id)))
    throw new AppError(400, "ID de inspección inválido.");
  return new ObjectId(id);
}
function createMongoRepository(collection = getInspections) {
  return {
    async list(equipoId) {
      return (await collection())
        .find(equipoId ? { equipoId } : {})
        .sort({ fecha: -1, _id: -1 })
        .toArray();
    },
    async create(data) {
      const result = await (
        await collection()
      ).insertOne({ ...data, creadaEn: new Date() });
      return { id: result.insertedId.toHexString() };
    },
    async update(id, data) {
      const _id = objectId(id);
      const result = await (
        await collection()
      ).updateOne({ _id }, { $set: { ...data, actualizadaEn: new Date() } });
      if (!result.matchedCount)
        throw new AppError(404, "Inspección no encontrada.");
    },
  };
}
module.exports = { createMongoRepository, objectId };
