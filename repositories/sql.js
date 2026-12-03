const { sql: sqlDriver, getSql } = require("../connections/sql");
const { AppError } = require("../lib/errors");
const equipmentSelect = `SELECT e.Id AS id, e.CategoriaId AS categoriaId, c.Nombre AS categoria,
  e.Nombre AS nombre, e.Codigo AS codigo, e.Estado AS estado, e.RetiradoEn AS retiradoEn
  FROM dbo.Equipos e JOIN dbo.Categorias c ON c.Id=e.CategoriaId`;

function createSqlRepository(connect = getSql, sql = sqlDriver) {
  async function request() {
    return (await connect()).request();
  }
  async function transaction(work) {
    const tx = new sql.Transaction(await connect());
    await tx.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
    try {
      const result = await work(tx);
      await tx.commit();
      return result;
    } catch (error) {
      try {
        await tx.rollback();
      } catch {
        /* SQL Server puede haber abortado la transacción. */
      }
      throw error;
    }
  }
  return {
    async findUser(username) {
      const result = await (
        await request()
      )
        .input("username", sql.NVarChar(80), username)
        .query(
          "SELECT Id AS id, NombreUsuario AS username, PasswordHash AS passwordHash FROM dbo.Usuarios WHERE NombreUsuario=@username",
        );
      return result.recordset[0];
    },
    async categories() {
      return (
        await (
          await request()
        ).query(
          "SELECT c.Id AS id, c.Nombre AS nombre, COUNT(e.Id) AS equipos FROM dbo.Categorias c LEFT JOIN dbo.Equipos e ON e.CategoriaId=c.Id AND e.RetiradoEn IS NULL GROUP BY c.Id,c.Nombre ORDER BY c.Nombre",
        )
      ).recordset;
    },
    async createCategory(nombre) {
      return (
        await (
          await request()
        )
          .input("nombre", sql.NVarChar(80), nombre)
          .query(
            "INSERT dbo.Categorias(Nombre) OUTPUT INSERTED.Id AS id VALUES(@nombre)",
          )
      ).recordset[0];
    },
    async updateCategory(id, nombre) {
      const result = await (
        await request()
      )
        .input("id", sql.Int, id)
        .input("nombre", sql.NVarChar(80), nombre)
        .query("UPDATE dbo.Categorias SET Nombre=@nombre WHERE Id=@id");
      if (!result.rowsAffected[0])
        throw new AppError(404, "Categoría no encontrada.");
    },
    async deleteCategory(id) {
      // La FK impide eliminar categorías con equipos incluso ante solicitudes concurrentes.
      const result = await (
        await request()
      )
        .input("id", sql.Int, id)
        .query("DELETE dbo.Categorias WHERE Id=@id");
      if (!result.rowsAffected[0])
        throw new AppError(404, "Categoría no encontrada.");
    },
    async equipment(filters = {}) {
      const req = await request();
      const conditions = filters.incluirRetirados ? [] : ["e.RetiradoEn IS NULL"];
      if (filters.categoriaId) {
        req.input("categoriaId", sql.Int, filters.categoriaId);
        conditions.push("e.CategoriaId=@categoriaId");
      }
      if (filters.estado) {
        req.input("estado", sql.NVarChar(15), filters.estado);
        conditions.push("e.Estado=@estado");
      }
      return (
        await req.query(
          `${equipmentSelect}${conditions.length ? " WHERE " + conditions.join(" AND ") : ""} ORDER BY e.Id`,
        )
      ).recordset;
    },
    async equipmentById(id) {
      return (
        await (
          await request()
        )
          .input("id", sql.Int, id)
          .query(`${equipmentSelect} WHERE e.Id=@id AND e.RetiradoEn IS NULL`)
      ).recordset[0];
    },
    async createEquipment(data) {
      return (
        await (
          await request()
        )
          .input("categoria", sql.Int, data.categoriaId)
          .input("nombre", sql.NVarChar(120), data.nombre)
          .input("codigo", sql.NVarChar(40), data.codigo)
          .query(
            "INSERT dbo.Equipos(CategoriaId,Nombre,Codigo,Estado) OUTPUT INSERTED.Id AS id VALUES(@categoria,@nombre,@codigo,N'Disponible')",
          )
      ).recordset[0];
    },
    async updateEquipment(id, data) {
      const result = await (
        await request()
      )
        .input("id", sql.Int, id)
        .input("categoria", sql.Int, data.categoriaId)
        .input("nombre", sql.NVarChar(120), data.nombre)
        .input("codigo", sql.NVarChar(40), data.codigo)
        .query(
          "UPDATE dbo.Equipos SET CategoriaId=@categoria,Nombre=@nombre,Codigo=@codigo WHERE Id=@id AND RetiradoEn IS NULL",
        );
      if (!result.rowsAffected[0])
        throw new AppError(404, "Equipo no encontrado.");
    },
    async deleteEquipment(id) {
      return transaction(async (tx) => {
        // Mismo orden de bloqueos que préstamo/devolución: equipo, después préstamos.
        const equipment = (await new sql.Request(tx).input("id", sql.Int, id)
          .query("SELECT Id,Estado,RetiradoEn FROM dbo.Equipos WITH (UPDLOCK,HOLDLOCK) WHERE Id=@id")).recordset[0];
        if (!equipment || equipment.RetiradoEn)
          throw new AppError(404, "Equipo no encontrado.");
        const active = (await new sql.Request(tx).input("id", sql.Int, id)
          .query("SELECT TOP (1) Id FROM dbo.Prestamos WHERE EquipoId=@id AND FechaDevolucion IS NULL")).recordset;
        if (equipment.Estado !== "Disponible" || active.length)
          throw new AppError(409, "No puedes eliminar un equipo con un préstamo activo. Registra primero su devolución.");
        const history = (await new sql.Request(tx).input("id", sql.Int, id)
          .query("SELECT TOP (1) Id FROM dbo.Prestamos WHERE EquipoId=@id")).recordset;
        // Sin préstamos se borra; con historial se retira sin romper sus referencias.
        await new sql.Request(tx).input("id", sql.Int, id).query(history.length
          ? "UPDATE dbo.Equipos SET RetiradoEn=SYSUTCDATETIME() WHERE Id=@id"
          : "DELETE dbo.Equipos WHERE Id=@id");
      });
    },
    async loans() {
      return (
        await (
          await request()
        )
          .query(`SELECT p.Id AS id,p.EquipoId AS equipoId,e.Nombre AS equipo,e.Codigo AS codigo,
        p.Estudiante AS estudiante,p.FechaPrestamo AS fechaPrestamo,p.FechaDevolucion AS fechaDevolucion,
        u.NombreUsuario AS encargado,e.RetiradoEn AS equipoRetiradoEn FROM dbo.Prestamos p JOIN dbo.Equipos e ON e.Id=p.EquipoId
        JOIN dbo.Usuarios u ON u.Id=p.UsuarioId ORDER BY p.FechaPrestamo DESC,p.Id DESC`)
      ).recordset;
    },
    async lend(equipoId, estudiante, usuarioId) {
      return transaction(async (tx) => {
        // Actualización condicional + bloqueo: solo una transacción cambia Disponible a Prestado.
        const changed = await new sql.Request(tx)
          .input("equipo", sql.Int, equipoId)
          .query(
            "UPDATE dbo.Equipos WITH (UPDLOCK, HOLDLOCK) SET Estado=N'Prestado' WHERE Id=@equipo AND Estado=N'Disponible' AND RetiradoEn IS NULL",
          );
        if (!changed.rowsAffected[0])
          throw new AppError(
            409,
            "El equipo ya está prestado o no existe. Actualiza el listado.",
          );
        const result = await new sql.Request(tx)
          .input("equipo", sql.Int, equipoId)
          .input("estudiante", sql.NVarChar(120), estudiante)
          .input("usuario", sql.Int, usuarioId)
          .query(
            "INSERT dbo.Prestamos(EquipoId,Estudiante,UsuarioId) OUTPUT INSERTED.Id AS id VALUES(@equipo,@estudiante,@usuario)",
          );
        return result.recordset[0];
      });
    },
    async returnLoan(id) {
      // La referencia EquipoId es inmutable. Leerla antes de iniciar evita conservar
      // un bloqueo compartido de Prestamos mientras se espera el bloqueo de Equipos.
      const loan = (
        await new sql.Request(await connect())
          .input("id", sql.Int, id)
          .query("SELECT EquipoId AS equipoId FROM dbo.Prestamos WHERE Id=@id")
      ).recordset[0];
      if (!loan) throw new AppError(404, "Préstamo no encontrado.");
      return transaction(async (tx) => {
        // Mismo orden de bloqueos que el préstamo: primero Equipos, luego Prestamos.
        await new sql.Request(tx)
          .input("equipo", sql.Int, loan.equipoId)
          .query(
            "SELECT Id FROM dbo.Equipos WITH (UPDLOCK,HOLDLOCK) WHERE Id=@equipo",
          );
        const updated = await new sql.Request(tx)
          .input("id", sql.Int, id)
          .query(
            "UPDATE dbo.Prestamos SET FechaDevolucion=SYSUTCDATETIME() WHERE Id=@id AND FechaDevolucion IS NULL",
          );
        if (!updated.rowsAffected[0])
          throw new AppError(409, "Este préstamo ya fue devuelto.");
        await new sql.Request(tx)
          .input("equipo", sql.Int, loan.equipoId)
          .query(
            "UPDATE dbo.Equipos SET Estado=N'Disponible' WHERE Id=@equipo",
          );
      });
    },
  };
}
module.exports = { createSqlRepository };
