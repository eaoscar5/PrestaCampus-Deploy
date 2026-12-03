"use strict";
const root = document.querySelector("#app");
function configuredApiBaseUrl() {
  const value = String(window.PrestaCampusConfig?.apiBaseUrl || "").trim();
  if (!value) return "";
  const url = new URL(value);
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  )
    throw new Error("apiBaseUrl debe ser el origen HTTPS de la API, sin /api.");
  return url.origin;
}
const apiBaseUrl = configuredApiBaseUrl();
const paths = {
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  laptop:
    '<rect x="4" y="4" width="16" height="12" rx="1.5"/><path d="m2 20 2-4h16l2 4H2Z"/>',
  loan: '<path d="M4 7h15m-4-4 4 4-4 4M20 17H5m4-4-4 4 4 4"/>',
  inspect:
    '<rect x="6" y="4" width="13" height="17" rx="2"/><path d="M9 4V2h6v4H9M9 13l2 2 5-5"/>',
  search: '<circle cx="10" cy="10" r="6"/><path d="m15 15 5 5"/>',
  history: '<path d="M3 11a9 9 0 1 1 3 8M3 4v7h7m2-4v5l3 2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  edit: '<path d="m4 16-1 5 5-1L20 8l-4-4L4 16ZM14 6l4 4"/>',
  trash: '<path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10v1"/>',
  logout: '<path d="M9 3H4v18h5m5-15 6 6-6 6M9 12h11"/>',
  shield:
    '<path d="m12 3 8 3v6c0 5-8 9-8 9S4 17 4 12V6l8-3Z"/><path d="m8 12 3 3 5-6"/>',
  calendar:
    '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 11h18"/>',
  arrow: '<path d="M4 12h16m-6-6 6 6-6 6"/>',
};
const icon = (name) =>
  `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${paths[name] || paths.grid}</svg>`;
const esc = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (char) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        char
      ],
  );
const views = {
  categorias: {
    title: "Categorías",
    label: "Organiza los equipos por tipo y mantén tu catálogo al día.",
    icon: "grid",
    section: "CATÁLOGOS",
    number: "02",
  },
  equipos: {
    title: "Equipos",
    label: "Un lugar para administrar los equipos de tu campus.",
    icon: "laptop",
    section: "CATÁLOGOS",
    number: "03",
  },
  prestamos: {
    title: "Préstamos",
    label:
      "Registra una salida, recibe una devolución y conserva el historial.",
    icon: "loan",
    section: "OPERACIONES",
    number: "04",
  },
  inspecciones: {
    title: "Inspecciones",
    label: "Cada revisión cuenta. Registra el estado físico de tus equipos.",
    icon: "inspect",
    section: "OPERACIONES",
    number: "05",
  },
  disponibilidad: {
    title: "Consulta de disponibilidad",
    label: "Encuentra el equipo que necesitas y consulta su disponibilidad.",
    icon: "search",
    section: "CONSULTAS",
    number: "06",
  },
  historial: {
    title: "Historial de inspecciones",
    label: "Consulta las revisiones y observaciones de cada equipo.",
    icon: "history",
    section: "CONSULTAS",
    number: "07",
  },
};
let session = { user: null, csrf: "", configured: false, preview: false };
let data = { categories: [], equipment: [], loans: [], inspections: [] };
let editing = null;
let renderSequence = 0;
let noticeTimer;
const localDate = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
function dateLabel(value, time = false) {
  if (!value) return "—";
  const d = new Date(value.length === 10 ? value + "T12:00:00" : value);
  return new Intl.DateTimeFormat("es-MX", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    ...(time ? { hour: "2-digit", minute: "2-digit" } : {}),
  }).format(d);
}
async function api(path, method = "GET", body) {
  const needsCsrf = !["GET", "HEAD", "OPTIONS"].includes(method.toUpperCase());
  const response = await fetch(apiBaseUrl + "/api" + path, {
    method,
    credentials: "include",
    headers: {
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(needsCsrf && session.csrf ? { "X-CSRF-Token": session.csrf } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  let result = null;
  if (response.status !== 204) {
    const raw = await response.text();
    try {
      result = raw ? JSON.parse(raw) : null;
    } catch {
      result = null;
    }
  }
  if (!response.ok) {
    if (response.status === 401 && path !== "/login") {
      session.user = null;
      location.hash = "login";
    }
    throw new Error(
      result?.error ||
        `No se pudo completar la solicitud (HTTP ${response.status}).`,
    );
  }
  if (response.status !== 204 && !result)
    throw new Error("Respuesta inválida del servidor.");
  return result;
}
function notify(message, error = false) {
  const box = document.querySelector("#notice");
  clearTimeout(noticeTimer);
  box.textContent = message;
  box.className = "notice" + (error ? " error" : "");
  box.hidden = false;
  noticeTimer = setTimeout(
    () => {
      box.hidden = true;
    },
    error ? 10000 : 5000,
  );
}
const previewBanner = () =>
  session.preview
    ? '<div class="preview-banner">MOCKUP · Datos simulados en memoria para pruebas. No representa una conexión cloud y se reinicia al cerrar.</div>'
    : "";
function brand() {
  return '<a class="brand" href="#equipos"><span class="brand-mark">p</span><span><span class="brand-name">PrestaCampus</span><span class="brand-sub">GESTIÓN DE EQUIPOS</span></span></a>';
}
function login() {
  root.innerHTML = `${previewBanner()}<main class="login-layout"><section class="login-intro">${brand()}<div class="login-copy"><span class="eyebrow">EQUIPOS QUE SIGUEN APRENDIENDO</span><h1>Más organización.<br><span>Más posibilidades.</span></h1><p>Administra los préstamos y el cuidado de los equipos que acompañan a tu comunidad escolar.</p><div class="login-features"><span>${icon("loan")} Préstamos organizados</span><span>${icon("inspect")} Equipos cuidados</span></div></div><div class="login-intro-footer"><span>Un campus conectado, un recurso a la vez.</span><span>PrestaCampus</span></div></section><section class="login-main"><div class="login-card"><span class="eyebrow">BIENVENIDO A TU CAMPUS</span><h2>Inicia sesión</h2><p>Ingresa con tu cuenta de encargado para continuar.</p>${!session.configured ? '<div class="config-note">Configuración pendiente. Completa el archivo .env y prepara las bases cloud siguiendo el README. No hay un usuario predeterminado.</div>' : ""}<form id="login-form"><div class="error-text" role="alert"></div>${field("Usuario", '<input name="username" required maxlength="80" autocomplete="username" placeholder="Tu nombre de usuario">')}${field("Contraseña", '<input name="password" type="password" required maxlength="200" autocomplete="current-password" placeholder="Tu contraseña">')}<button class="button full" type="submit">Iniciar sesión ${icon("arrow")}</button></form><div class="login-lock">${icon("shield")}<span>Acceso exclusivo para personal autorizado.<br>Tu sesión se mantiene protegida.</span></div><div class="login-bottom">PrestaCampus · Gestión escolar de equipos</div></div></section></main>`;
}
function shell(view) {
  const config = views[view];
  const nav = Object.entries(views)
    .map(
      ([key, item], index) =>
        `${index === 0 ? '<div class="nav-group-label">GESTIÓN DEL CAMPUS</div>' : index === 4 ? '<div class="nav-group-label second">CONSULTAS</div>' : ""}<a class="nav-link ${key === view ? "active" : ""}" href="#${key}" ${key === view ? 'aria-current="page"' : ""}>${icon(item.icon)}${esc(key === "disponibilidad" ? "Disponibilidad" : key === "historial" ? "Historial de inspecciones" : item.title)}</a>`,
    )
    .join("");
  root.innerHTML = `${previewBanner()}<div class="shell"><aside class="sidebar">${brand()}<nav aria-label="Menú principal">${nav}</nav><div class="sidebar-bottom"><div class="semester"><strong>Recursos para aprender</strong><span>Organiza · Presta · Cuida</span></div><div class="user-box"><span class="avatar">${esc(session.user.username.slice(0, 2).toUpperCase())}</span><div class="user-details"><strong>${esc(session.user.username)}</strong><span>Encargado de equipos</span></div><button type="button" class="logout" data-action="logout" title="Cerrar sesión" aria-label="Cerrar sesión">${icon("logout")}</button></div></div></aside><div class="workspace"><header class="topbar"><div class="mobile-brand"><span class="brand-mark">p</span>PrestaCampus</div><div class="breadcrumb">Campus <span>/</span><strong>${esc(config.title)}</strong></div><div class="term">${icon("calendar")}<span>${esc(new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "long", year: "numeric" }).format(new Date()))}</span><button class="mobile-logout" data-action="logout" aria-label="Cerrar sesión">${icon("logout")}</button></div></header><main class="content"><div class="page-heading"><div><span class="eyebrow">${config.section} / PRESTACAMPUS</span><h1>${config.title}</h1><p>${config.label}</p></div><span class="view-number">${config.number} / 07</span></div><div id="view-content" aria-busy="true"><div class="panel empty">Cargando información…</div></div><footer class="footer"><span><strong>PrestaCampus</strong> · Equipos que siguen aprendiendo</span><span>Proyecto académico · Bases de datos en la nube</span></footer></main></div></div>`;
}
function field(label, input, note = "") {
  return `<label class="form-field"><span>${esc(label)}</span>${input}${note ? `<div class="field-note">${esc(note)}</div>` : ""}</label>`;
}
function input(name, value = "", placeholder = "", max = 120) {
  return `<input name="${name}" value="${esc(value)}" placeholder="${esc(placeholder)}" required maxlength="${max}">`;
}
function select(name, options, selected, placeholder) {
  return `<select name="${name}" ${placeholder || !options.some(([value]) => value === "") ? "required" : ""}>${placeholder ? `<option value="">${esc(placeholder)}</option>` : ""}${options.map(([value, label]) => `<option value="${esc(value)}" ${String(selected) === String(value) ? "selected" : ""}>${esc(label)}</option>`).join("")}</select>`;
}
function categoryOptions() {
  return data.categories.map((c) => [c.id, c.nombre]);
}
function equipmentOptions(equipment = data.equipment) {
  return equipment.map((e) => [e.id, `${e.codigo} · ${e.nombre}`]);
}
function stat(value, label, iconName, color = "") {
  return `<div class="stat"><div class="stat-icon ${color}">${icon(iconName)}</div><div><div class="stat-value">${value}</div><div class="stat-label">${esc(label)}</div></div></div>`;
}
function equipmentStats() {
  return `<div class="stats">${stat(data.equipment.length, "Equipos registrados", "laptop")}${stat(data.equipment.filter((e) => e.estado === "Disponible").length, "Disponibles para préstamo", "check", "green")}${stat(data.equipment.filter((e) => e.estado === "Prestado").length, "Actualmente prestados", "loan", "amber")}</div>`;
}
function panelForm(title, subtitle, formId, fields, help) {
  return `<section class="panel"><div class="panel-head"><div><h2>${title}</h2><p>${subtitle}</p></div></div><form class="panel-body" id="${formId}"><div class="error-text" role="alert"></div>${fields}<button class="button full" type="submit">${icon(editing ? "check" : "plus")}${editing ? "Guardar cambios" : formId === "loan-form" ? "Registrar préstamo" : formId === "inspection-form" ? "Guardar inspección" : "Registrar " + (formId === "category-form" ? "categoría" : "equipo")}</button>${editing ? '<button class="button secondary full" type="button" data-action="cancel-edit">Cancelar edición</button>' : ""}</form><div class="form-help">${icon("info")}<span>${help}</span></div></section>`;
}
function tablePanel(
  title,
  subtitle,
  headers,
  rows,
  count,
  origin,
  filters = "",
) {
  return `<section class="panel"><div class="panel-head"><div><h2>${title}</h2><p>${subtitle}</p></div><span class="count-badge">${count} registro${count === 1 ? "" : "s"}</span></div>${filters}<div class="table-wrap"><table><thead><tr>${headers.map((h) => `<th scope="col">${h}</th>`).join("")}</tr></thead><tbody>${rows || `<tr><td colspan="${headers.length}" class="empty">No hay registros para mostrar.</td></tr>`}</tbody></table></div><div class="table-foot"><span>${count} registro${count === 1 ? "" : "s"} en el listado</span><span>${icon("shield")}${origin}</span></div></section>`;
}
function rowActions(type, id, name, canDelete = true) {
  return `<div class="row-actions"><button class="icon-button" data-action="edit-${type}" data-id="${esc(id)}" aria-label="Editar ${esc(name)}" title="Editar">${icon("edit")}</button>${canDelete ? `<button class="icon-button delete" data-action="delete-${type}" data-id="${esc(id)}" aria-label="Eliminar ${esc(name)}" title="Eliminar">${icon("trash")}</button>` : ""}</div>`;
}
function badge(state) {
  return `<span class="badge ${["Prestado", "Con observaciones"].includes(state) ? "loan" : state === "Requiere reparación" ? "repair" : ""}">${esc(state)}</span>`;
}
function equipmentRows(items, actions = true) {
  return items
    .map(
      (e) =>
        `<tr><td class="mono">${esc(e.codigo)}</td><td class="item-name">${esc(e.nombre)}<div class="subtext">ID ${e.id}</div></td><td>${esc(e.categoria)}</td><td>${badge(e.estado)}</td>${actions ? `<td>${rowActions("equipment", e.id, e.nombre)}</td>` : ""}</tr>`,
    )
    .join("");
}
function renderCategories() {
  const c = editing || {};
  return `<div class="stats">${stat(data.categories.length, "Categorías registradas", "grid")}${stat(data.equipment.length, "Equipos clasificados", "laptop", "green")}${stat(data.categories.filter((c) => !c.equipos).length, "Categorías sin equipos", "grid", "amber")}</div><div class="work-grid">${panelForm(editing ? "Editar categoría" : "Nueva categoría", "Una clasificación sencilla para tus equipos.", "category-form", field("Nombre de la categoría", input("nombre", c.nombre, "Ej. Laptops", 80)), "Solo puedes eliminar categorías que no tengan equipos asociados.")} ${tablePanel("Catálogo de categorías", "Tipos de equipo de tu campus.", ["ID", "Categoría", "Equipos", "Acciones"], data.categories.map((c) => `<tr><td class="mono">${String(c.id).padStart(2, "0")}</td><td class="item-name">${esc(c.nombre)}</td><td>${c.equipos}</td><td>${rowActions("category", c.id, c.nombre)}</td></tr>`).join(""), data.categories.length, "SQL Server")}</div>`;
}
function renderEquipment() {
  const e = editing || {};
  return `${equipmentStats()}<div class="work-grid">${panelForm(editing ? "Editar equipo" : "Nuevo equipo", "Completa los datos para agregar un equipo.", "equipment-form", field("Nombre del equipo", input("nombre", e.nombre, "Ej. Laptop Lenovo ThinkPad")) + field("Categoría", select("categoriaId", categoryOptions(), e.categoriaId, "Selecciona una categoría")) + field("Código único", input("codigo", e.codigo, "Ej. LAP-003", 40), "Un identificador diferente para cada equipo."), "Los equipos nuevos se registran como disponibles. El estado cambia al prestar o devolver.")} ${tablePanel("Catálogo de equipos", "Consulta y administra tus recursos escolares.", ["Código", "Equipo", "Categoría", "Estado", "Acciones"], equipmentRows(data.equipment), data.equipment.length, "SQL Server")}</div><div class="info-strip">${icon("info")}<span>Puedes eliminar equipos disponibles sin préstamos activos. Si tienen préstamos devueltos, se retiran del catálogo y conservan su historial.</span></div>`;
}
function loanRows(items, active) {
  return items.map((l) => '<tr><td class="item-name">' + esc(l.equipo) +
    '<div class="subtext">' + esc(l.codigo) + ' · ' + esc(l.estudiante) +
    (l.equipoRetiradoEn ? ' · Equipo retirado' : '') + '</div></td><td>' +
    esc(dateLabel(l.fechaPrestamo, true)) + '</td><td>' +
    (l.fechaDevolucion ? esc(dateLabel(l.fechaDevolucion, true)) : 'Pendiente') +
    '</td><td>' + (active ? '<button class="button secondary compact" data-action="return" data-id="' + l.id + '">' + icon('loan') + ' Devolver</button>' : badge('Devuelto')) + '</td></tr>').join('');
}
function renderLoans() {
  const active = data.loans.filter((l) => !l.fechaDevolucion);
  const returned = data.loans.filter((l) => l.fechaDevolucion);
  const headings = ['Equipo / estudiante', 'Fecha de salida', 'Devolución', 'Estado / acción'];
  const form = panelForm('Nuevo préstamo', 'Asigna un equipo disponible a un estudiante.', 'loan-form', field('Equipo disponible', select('equipoId', equipmentOptions(data.equipment.filter((e) => e.estado === 'Disponible')), '', 'Selecciona un equipo')) + field('Nombre del estudiante', input('estudiante', '', 'Nombre completo')), 'La fecha se registra automáticamente. Al devolver, el préstamo pasa al historial y el equipo queda disponible.');
  return '<div class="stats">' + stat(active.length, 'Préstamos activos', 'loan', 'amber') + stat(data.equipment.filter((e) => e.estado === 'Disponible').length, 'Equipos disponibles', 'laptop', 'green') + stat(returned.length, 'Préstamos devueltos', 'history') + '</div><div class="work-grid">' + form + tablePanel('Préstamos activos', 'Equipos pendientes de devolución.', headings, loanRows(active, true), active.length, 'SQL Server') + '</div><div class="loan-history">' + tablePanel('Historial de préstamos devueltos', 'Devoluciones conservadas, incluidos equipos retirados del catálogo.', headings, loanRows(returned, false), returned.length, 'SQL Server') + '</div>';
}
function defaultRevision(equipoId) {
  const type = (
    data.equipment.find((e) => String(e.id) === String(equipoId))?.categoria ||
    ""
  ).toLowerCase();
  if (type.includes("laptop"))
    return { pantalla: "", teclado: "", bateria: "" };
  if (type.includes("proyector"))
    return { lampara: "", lente: "", cableHDMI: "" };
  if (type.includes("calculadora"))
    return { pantalla: "", teclas: "", alimentacion: "" };
  return { funcionamiento: "", exterior: "" };
}
function revisionFields(revision) {
  return Object.entries(revision)
    .map(
      ([key, value]) =>
        `<div class="revision-row"><input data-revision-key aria-label="Nombre del aspecto" maxlength="40" required value="${esc(key)}" placeholder="Aspecto"><input data-revision-value aria-label="Resultado del aspecto" maxlength="200" required value="${esc(value)}" placeholder="Resultado"><button type="button" class="icon-button" data-action="remove-revision" aria-label="Quitar aspecto">${icon("trash")}</button></div>`,
    )
    .join("");
}
function inspectionRows(items, actions) {
  return items
    .map((i) => {
      const equipo = data.equipment.find((e) => e.id === i.equipoId);
      return `<tr><td>${esc(dateLabel(i.fecha))}</td><td class="item-name">${esc(equipo?.nombre || `Equipo #${i.equipoId}`)}<div class="subtext">${esc(i.tipoEquipo)}</div></td><td>${badge(i.estadoGeneral)}</td><td><div class="details">${esc(i.observaciones || "Sin observaciones")}<details><summary>Ver revisión</summary><dl>${Object.entries(
        i.revision || {},
      )
        .map(([k, value]) => `<dt>${esc(k)}</dt><dd>${esc(value)}</dd>`)
        .join(
          "",
        )}</dl></details></div></td>${actions ? `<td>${rowActions("inspection", i._id, "inspección", false)}</td>` : ""}</tr>`;
    })
    .join("");
}
function renderInspections() {
  const i = editing || {};
  const fields =
    field(
      "Equipo a inspeccionar",
      select(
        "equipoId",
        equipmentOptions(),
        i.equipoId,
        "Selecciona un equipo",
      ),
    ) +
    field(
      "Fecha de inspección",
      `<input type="date" name="fecha" min="1900-01-01" required value="${esc(i.fecha || localDate())}">`,
    ) +
    field(
      "Estado general",
      select(
        "estadoGeneral",
        ["Buen estado", "Con observaciones", "Requiere reparación"].map((s) => [
          s,
          s,
        ]),
        i.estadoGeneral,
        "Selecciona el estado",
      ),
    ) +
    '<div class="revision-title">REVISIÓN FÍSICA</div><div class="revision-fields"><div id="revision-fields">' +
    revisionFields(i.revision || {}) +
    '</div><button class="button secondary compact" type="button" data-action="add-revision">' +
    icon("plus") +
    " Agregar aspecto</button></div>" +
    field(
      "Observaciones",
      `<textarea name="observaciones" maxlength="1000" placeholder="Detalles que ayuden en la siguiente revisión…">${esc(i.observaciones || "")}</textarea>`,
    );
  return `<div class="work-grid">${panelForm(editing ? "Editar inspección" : "Nueva inspección", "Una revisión adaptada a cada tipo de equipo.", "inspection-form", fields, "Los aspectos cambian según el tipo de equipo. Puedes agregar o quitar campos de revisión.")} ${tablePanel("Inspecciones registradas", "Revisa o actualiza una inspección existente.", ["Fecha", "Equipo", "Estado general", "Observaciones", "Acción"], inspectionRows(data.inspections, true), data.inspections.length, "MongoDB Atlas")}</div>`;
}
function renderAvailability() {
  const filters = `<form class="filters" id="availability-filter">${field("Categoría", select("categoriaId", [["", "Todas las categorías"], ...categoryOptions()]))}${field(
    "Estado",
    select("estado", [
      ["", "Todos los estados"],
      ["Disponible", "Disponible"],
      ["Prestado", "Prestado"],
    ]),
  )}<button class="button secondary" type="submit">${icon("search")} Consultar</button></form>`;
  return `${equipmentStats()}${tablePanel("Disponibilidad de equipos", "Filtra para encontrar el recurso que necesitas.", ["Código", "Equipo", "Categoría", "Estado"], equipmentRows(data.equipment, false), data.equipment.length, "SQL Server", filters)}<div class="info-strip">${icon("info")}<span>La disponibilidad se actualiza con cada préstamo y devolución. Usa Consultar para obtener el estado más reciente.</span></div>`;
}
function renderHistory() {
  const filters = `<form class="filters" id="history-filter">${field("Equipo", select("equipoId", [["", "Todos los equipos"], ...equipmentOptions()]))}<button class="button secondary" type="submit">${icon("search")} Consultar</button></form>`;
  return `${tablePanel("Historial de inspecciones", "El cuidado de cada equipo a través del tiempo.", ["Fecha", "Equipo", "Estado general", "Observaciones"], inspectionRows(data.inspections, false), data.inspections.length, "MongoDB Atlas", filters)}<div class="info-strip">${icon("info")}<span>Abre «Ver revisión» para consultar los aspectos específicos que se revisaron en cada equipo.</span></div>`;
}
const renderers = {
  categorias: renderCategories,
  equipos: renderEquipment,
  prestamos: renderLoans,
  inspecciones: renderInspections,
  disponibilidad: renderAvailability,
  historial: renderHistory,
};
async function showView() {
  const sequence = ++renderSequence;
  let view = location.hash.slice(1) || "equipos";
  editing = null;
  if (!session.user) {
    login();
    return;
  }
  if (!views[view]) {
    location.hash = "equipos";
    return;
  }
  shell(view);
  try {
    const [categories, equipment, loans, inspections] = await Promise.all([
      ["categorias", "equipos", "disponibilidad"].includes(view)
        ? api("/categorias")
        : [],
      api(view === "historial" ? "/equipos?incluirRetirados=true" : "/equipos"),
      view === "prestamos" ? api("/prestamos") : [],
      ["inspecciones", "historial"].includes(view) ? api("/inspecciones") : [],
    ]);
    if (sequence !== renderSequence) return;
    data = { categories, equipment, loans, inspections };
    draw();
  } catch (error) {
    if (sequence !== renderSequence) return;
    const content = document.querySelector("#view-content");
    content.setAttribute("aria-busy", "false");
    content.innerHTML = `<div class="load-error"><strong>No se pudo cargar la información</strong><p>${esc(error.message)}</p><button class="button secondary" data-action="reload">Reintentar</button></div>`;
  }
}
function draw() {
  const view = location.hash.slice(1) || "equipos";
  const content = document.querySelector("#view-content");
  content.setAttribute("aria-busy", "false");
  content.innerHTML = renderers[view]();
}
async function confirmDelete(description) {
  const dialog = document.querySelector("#confirm-dialog");
  document.querySelector("#confirm-description").textContent = description;
  dialog.returnValue = "cancel";
  return new Promise((resolve) => {
    dialog.addEventListener(
      "close",
      () => resolve(dialog.returnValue === "confirm"),
      { once: true },
    );
    dialog.showModal();
  });
}
document.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-action]");
  if (!button) return;
  const { action, id } = button.dataset;
  try {
    if (action === "reload") return await showView();
    if (action === "logout") {
      await api("/logout", "POST");
      session = await api("/session");
      location.hash = "login";
      login();
      return;
    }
    if (action === "cancel-edit") {
      editing = null;
      draw();
      return;
    }
    if (action === "add-revision") {
      const holder = document.querySelector("#revision-fields");
      if (holder.children.length >= 12)
        return notify("Puedes registrar hasta 12 aspectos.", true);
      holder.insertAdjacentHTML("beforeend", revisionFields({ "": "" }));
      return;
    }
    if (action === "remove-revision") {
      button.closest(".revision-row").remove();
      return;
    }
    if (action.startsWith("edit-")) {
      editing =
        action === "edit-category"
          ? data.categories.find((c) => c.id === Number(id))
          : action === "edit-equipment"
            ? data.equipment.find((e) => e.id === Number(id))
            : data.inspections.find((i) => i._id === id);
      draw();
      document
        .querySelector("#view-content input, #view-content select")
        ?.focus();
      return;
    }
    if (action.startsWith("delete-")) {
      if (
        !(await confirmDelete(
          action === "delete-equipment"
            ? "Se quitará este equipo del catálogo si está disponible y no tiene préstamos activos. Sus préstamos devueltos e inspecciones se conservan. Su código seguirá reservado si conserva historial."
            : "Se eliminará esta categoría si no tiene equipos asociados, incluidos equipos retirados.",
        ))
      )
        return;
      await api(
        (action === "delete-category" ? "/categorias/" : "/equipos/") + id,
        "DELETE",
      );
      notify(action === "delete-equipment" ? "Equipo eliminado del catálogo. Su historial se conserva." : "Registro eliminado.");
      await showView();
      return;
    }
    if (action === "return") {
      button.disabled = true;
      await api(`/prestamos/${id}/devolucion`, "POST");
      notify("Devolución registrada. El equipo está disponible.");
      await showView();
    }
  } catch (error) {
    button.disabled = false;
    notify(error.message, true);
  }
});
document.addEventListener("change", (event) => {
  if (
    event.target.name === "equipoId" &&
    event.target.closest("#inspection-form")
  ) {
    document.querySelector("#revision-fields").innerHTML = event.target.value
      ? revisionFields(defaultRevision(event.target.value))
      : "";
  }
});
document.addEventListener("submit", async (event) => {
  const form = event.target;
  if (form.closest("#confirm-dialog")) return;
  event.preventDefault();
  const fields = Object.fromEntries(new FormData(form));
  const errorBox = form.querySelector(".error-text");
  const submit = form.querySelector('[type="submit"]');
  if (errorBox) errorBox.textContent = "";
  submit.disabled = true;
  try {
    if (form.id === "login-form") {
      const result = await api("/login", "POST", fields);
      session = { ...session, ...result };
      if (location.hash === "#equipos") await showView();
      else location.hash = "equipos";
      return;
    }
    if (form.id === "availability-filter" || form.id === "history-filter") {
      const params = new URLSearchParams(
        Object.entries(fields).filter(([, value]) => value),
      );
      const history = form.id === "history-filter";
      const items = await api(
        `${history ? "/inspecciones" : "/equipos"}?${params}`,
      );
      const panel = form.closest(".panel");
      panel.querySelector("tbody").innerHTML =
        (history
          ? inspectionRows(items, false)
          : equipmentRows(items, false)) ||
        `<tr><td class="empty" colspan="4">No hay registros para estos filtros.</td></tr>`;
      panel.querySelector(".count-badge").textContent =
        `${items.length} registro${items.length === 1 ? "" : "s"}`;
      panel.querySelector(".table-foot span").textContent =
        `${items.length} registro${items.length === 1 ? "" : "s"} en el listado`;
      return;
    }
    if (form.id === "category-form")
      await api(
        "/categorias" + (editing ? "/" + editing.id : ""),
        editing ? "PUT" : "POST",
        fields,
      );
    if (form.id === "equipment-form")
      await api(
        "/equipos" + (editing ? "/" + editing.id : ""),
        editing ? "PUT" : "POST",
        fields,
      );
    if (form.id === "loan-form") await api("/prestamos", "POST", fields);
    if (form.id === "inspection-form") {
      fields.revision = {};
      const keys = new Set();
      for (const row of form.querySelectorAll(".revision-row")) {
        const key = row.querySelector("[data-revision-key]").value.trim();
        if (keys.has(key))
          throw new Error(
            "Cada aspecto de la revisión debe tener un nombre diferente.",
          );
        keys.add(key);
        Object.defineProperty(fields.revision, key, {
          value: row.querySelector("[data-revision-value]").value,
          enumerable: true,
        });
      }
      await api(
        "/inspecciones" + (editing ? "/" + editing._id : ""),
        editing ? "PUT" : "POST",
        fields,
      );
    }
    notify(editing ? "Cambios guardados." : "Registro guardado correctamente.");
    await showView();
  } catch (error) {
    if (errorBox) errorBox.textContent = error.message;
    else notify(error.message, true);
  } finally {
    submit.disabled = false;
  }
});
window.addEventListener("hashchange", showView);
(async () => {
  try {
    session = await api("/session");
    await showView();
  } catch {
    root.innerHTML =
      '<main class="content"><div class="load-error">No se pudo conectar con PrestaCampus. Recarga la página.</div></main>';
  }
})();
