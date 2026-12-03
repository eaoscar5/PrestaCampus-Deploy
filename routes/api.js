const express = require("express");
const { randomBytes } = require("node:crypto");
const { rateLimit } = require("express-rate-limit");
const { verifyPassword, hashPassword } = require("../lib/passwords");
const { AppError } = require("../lib/errors");
const v = require("../lib/validation");
const regenerate = (req) =>
  new Promise((resolve, reject) =>
    req.session.regenerate((error) => (error ? reject(error) : resolve())),
  );

function createApi({ sqlRepo, mongoRepo, configured = true, preview = false }) {
  const router = express.Router();
  const dummyHash = hashPassword(randomBytes(32).toString("hex"));
  router.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
  router.get("/session", (req, res) => {
    req.session.csrf ||= randomBytes(32).toString("hex");
    res.json({
      user: req.session.user || null,
      csrf: req.session.csrf,
      configured,
      preview,
    });
  });
  router.use((req, res, next) => {
    if (
      !["GET", "HEAD", "OPTIONS"].includes(req.method) &&
      (!req.session.csrf || req.get("X-CSRF-Token") !== req.session.csrf)
    )
      return next(
        new AppError(
          403,
          "La sesión del formulario expiró. Recarga la página.",
        ),
      );
    if (
      req.body != null &&
      (typeof req.body !== "object" || Array.isArray(req.body))
    )
      return next(new AppError(400, "Envía un objeto JSON válido."));
    req.body ||= {};
    next();
  });
  router.post(
    "/login",
    rateLimit({
      windowMs: 15 * 60 * 1000,
      limit: 10,
      standardHeaders: "draft-8",
      legacyHeaders: false,
      message: {
        error: "Demasiados intentos. Intenta de nuevo en 15 minutos.",
      },
    }),
    async (req, res) => {
      const username = v.text(req.body.username, "Usuario", 80);
      v.text(req.body.password, "Contraseña", 200);
      const password = req.body.password;
      const user = await sqlRepo.findUser(username);
      const valid = await verifyPassword(
        password,
        user ? user.passwordHash : await dummyHash,
      );
      if (!user || !valid)
        throw new AppError(401, "Usuario o contraseña incorrectos.");
      await regenerate(req);
      req.session.user = { id: user.id, username: user.username };
      req.session.csrf = randomBytes(32).toString("hex");
      res.json({ user: req.session.user, csrf: req.session.csrf });
    },
  );
  router.use((req, res, next) =>
    req.session.user
      ? next()
      : next(new AppError(401, "Inicia sesión para continuar.")),
  );
  router.post("/logout", (req, res, next) =>
    req.session.destroy((error) => {
      if (error) return next(error);
      res.clearCookie("prestacampus.sid", {
        httpOnly: true,
        sameSite: req.app.get("cookieSameSite"),
        secure: req.app.get("secureCookie"),
        path: "/",
      });
      res.status(204).end();
    }),
  );
  router.get("/categorias", async (req, res) =>
    res.json(await sqlRepo.categories()),
  );
  router.post("/categorias", async (req, res) =>
    res
      .status(201)
      .json(
        await sqlRepo.createCategory(v.text(req.body.nombre, "Nombre", 80)),
      ),
  );
  router.put("/categorias/:id", async (req, res) => {
    await sqlRepo.updateCategory(
      v.id(req.params.id),
      v.text(req.body.nombre, "Nombre", 80),
    );
    res.status(204).end();
  });
  router.delete("/categorias/:id", async (req, res) => {
    await sqlRepo.deleteCategory(v.id(req.params.id));
    res.status(204).end();
  });
  router.get("/equipos", async (req, res) => {
    const filters = { incluirRetirados: req.query.incluirRetirados === "true" };
    if (req.query.categoriaId)
      filters.categoriaId = v.id(req.query.categoriaId, "Categoría");
    if (req.query.estado) {
      if (!["Disponible", "Prestado"].includes(req.query.estado))
        throw new AppError(400, "Estado inválido.");
      filters.estado = req.query.estado;
    }
    res.json(await sqlRepo.equipment(filters));
  });
  function equipmentData(body) {
    return {
      categoriaId: v.id(body.categoriaId, "Categoría"),
      nombre: v.text(body.nombre, "Nombre", 120),
      codigo: v.text(body.codigo, "Código", 40),
    };
  }
  router.post("/equipos", async (req, res) =>
    res
      .status(201)
      .json(await sqlRepo.createEquipment(equipmentData(req.body))),
  );
  router.put("/equipos/:id", async (req, res) => {
    await sqlRepo.updateEquipment(v.id(req.params.id), equipmentData(req.body));
    res.status(204).end();
  });
  router.delete("/equipos/:id", async (req, res) => {
    await sqlRepo.deleteEquipment(v.id(req.params.id));
    res.status(204).end();
  });
  router.get("/prestamos", async (req, res) => res.json(await sqlRepo.loans()));
  router.post("/prestamos", async (req, res) =>
    res
      .status(201)
      .json(
        await sqlRepo.lend(
          v.id(req.body.equipoId, "Equipo"),
          v.text(req.body.estudiante, "Estudiante", 120),
          req.session.user.id,
        ),
      ),
  );
  router.post("/prestamos/:id/devolucion", async (req, res) => {
    await sqlRepo.returnLoan(v.id(req.params.id));
    res.status(204).end();
  });
  router.get("/inspecciones", async (req, res) =>
    res.json(
      await mongoRepo.list(
        req.query.equipoId ? v.id(req.query.equipoId, "Equipo") : undefined,
      ),
    ),
  );
  async function inspectionData(body) {
    const data = v.inspection(body);
    const equipo = await sqlRepo.equipmentById(data.equipoId);
    if (!equipo) throw new AppError(400, "El equipo no existe en SQL Server.");
    // Solo una referencia y el tipo al inspeccionar; no se copia el catálogo a MongoDB.
    return { ...data, tipoEquipo: equipo.categoria };
  }
  router.post("/inspecciones", async (req, res) =>
    res
      .status(201)
      .json(await mongoRepo.create(await inspectionData(req.body))),
  );
  router.put("/inspecciones/:id", async (req, res) => {
    await mongoRepo.update(req.params.id, await inspectionData(req.body));
    res.status(204).end();
  });
  router.use((req, res) =>
    res.status(404).json({ error: "Ruta no encontrada." }),
  );
  return router;
}
module.exports = { createApi };
