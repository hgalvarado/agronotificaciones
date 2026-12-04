// Propuesta a gerencia · Planificador de actividades de campo (Agrolíbano / Agropecuaria Montelíbano)
// Uso: NODE_PATH=<carpeta con pptxgenjs, react, react-dom, react-icons, sharp> node planificador_gerencia_build.js
// Cifras reales: planificador_datos.json (agregados leídos en SOLO LECTURA de los datos de AGL producción, 2026-11-25).
// Toda cifra que no sale de ahí está rotulada «ilustrativo» en la diapositiva.
const path = require("path");
const pptxgen = require("pptxgenjs");
const sharp = require("sharp");
const React = require("react");
const RDS = require("react-dom/server");
const fa = require("react-icons/fa6");
const { applyTheme } = require("C:/Users/Hhernandez/.claude/skills/synced/3169a938-2531-4073-9dc9-0479ad9fe306_d7161ee7-a555-46f7-accc-6aff5ce04920/pptx/scripts/apply_theme.js");

const REPO = "C:/HENRYALVARADO2022/agronotificaciones";
const OUT = path.join(__dirname, "Planificador_Propuesta_Gerencia.pptx");
const D = require("./planificador_datos.json");

// Identidad visual Agrolíbano (sistema_de_identidad_visual_agrolibano.md)
const THEME = {
  name: "Agrolibano Planificador",
  headFontFace: "Cambria",
  bodyFontFace: "Calibri",
  colors: {
    dk1: "1A2530", lt1: "FFFFFF", dk2: "165C27", lt2: "F4F6F8",
    accent1: "8CC63F", accent2: "00A99D", accent3: "F37021", accent4: "FFD100",
    accent5: "5B6B7A", accent6: "E2E8F0", hlink: "165C27", folHlink: "00A99D",
  },
};
const H = THEME.colors;
const ROJO = "C8372D", VERDE = "2E8B3E", AMBAR = "E0A100", VERDE_SUAVE = "E8F3DA", NARANJA_SUAVE = "FDE9DC", TURQ_SUAVE = "DDF3F1";

const pres = new pptxgen();
pres.layout = "LAYOUT_WIDE"; // 13.333 x 7.5
pres.title = "Planificador de actividades de campo · Propuesta a gerencia";
pres.author = "Torre de Control";
pres.company = "Agropecuaria Montelibano";
pres.theme = { headFontFace: THEME.headFontFace, bodyFontFace: THEME.bodyFontFace };
const C = pres.SchemeColor;

// ---------- utilidades ----------
const n0 = (v) => Math.round(v).toLocaleString("en-US");
const n1 = (v) => (Math.round(v * 10) / 10).toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const mill = (v) => (v / 1e6).toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

async function icon(name, hex = "FFFFFF") {
  const Comp = fa[name];
  if (!Comp) throw new Error("Icono no existe: " + name);
  const svg = RDS.renderToStaticMarkup(React.createElement(Comp, { size: 256, color: "#" + hex }));
  const buf = await sharp(Buffer.from(svg)).resize(256, 256).png().toBuffer();
  return "image/png;base64," + buf.toString("base64");
}
async function logo() {
  const buf = await sharp(REPO + "/public/marca/logo.svg").resize(512, 512).png().toBuffer();
  return "image/png;base64," + buf.toString("base64");
}

// ---------- layouts ----------
pres.defineSlideMaster({
  title: "Portada",
  background: { color: H.dk2 },
  objects: [
    { placeholder: { options: { name: "title", type: "title", x: 0.7, y: 1.6, w: 7.6, h: 2.0, fontSize: 46, bold: true, color: C.background1, fontFace: THEME.headFontFace, valign: "bottom", align: "left", margin: 0 }, text: "" } },
    { placeholder: { options: { name: "body", type: "body", x: 0.7, y: 3.85, w: 7.4, h: 1.5, fontSize: 21, color: C.accent1, valign: "top", margin: 0 }, text: "" } },
  ],
});
pres.defineSlideMaster({
  title: "Seccion",
  background: { color: H.dk2 },
  objects: [
    { placeholder: { options: { name: "title", type: "title", x: 0.8, y: 1.2, w: 11.7, h: 2.2, fontSize: 40, bold: true, color: C.background1, fontFace: THEME.headFontFace, valign: "bottom", align: "left", margin: 0 }, text: "" } },
    { placeholder: { options: { name: "body", type: "body", x: 0.8, y: 3.6, w: 11.0, h: 1.0, fontSize: 21, color: C.accent1, valign: "top", margin: 0 }, text: "" } },
  ],
  slideNumber: { x: 12.3, y: 6.95, w: 0.6, h: 0.3, fontSize: 10, color: C.accent1, align: "right" },
});
pres.defineSlideMaster({
  title: "Contenido",
  background: { color: H.lt1 },
  objects: [
    { placeholder: { options: { name: "title", type: "title", x: 0.6, y: 0.3, w: 12.1, h: 0.95, fontSize: 28, bold: true, color: C.text2, fontFace: THEME.headFontFace, valign: "middle", align: "left", margin: 0 }, text: "" } },
    { text: { text: "Planificador de actividades de campo · Propuesta a gerencia", options: { x: 0.6, y: 7.0, w: 7, h: 0.3, fontSize: 10, color: C.accent5, margin: 0 } } },
  ],
  slideNumber: { x: 12.1, y: 7.0, w: 0.6, h: 0.3, fontSize: 10, color: C.accent5, align: "right" },
});

let sec = "";
function slide(master, title, body) {
  const s = pres.addSlide({ masterName: master, sectionTitle: sec });
  if (title) s.addText(title, { placeholder: "title" });
  if (body) s.addText(body, { placeholder: "body" });
  return s;
}
function section(t) { sec = t; pres.addSection({ title: t }); }

// ---------- piezas ----------
function txt(s, text, o) { s.addText(text, Object.assign({ isTextBox: true, margin: 0, fontSize: 15, color: C.text1, valign: "top", fontFace: THEME.bodyFontFace }, o)); }
function box(s, x, y, w, h, fill, name, o = {}) {
  s.addShape(o.rect ? pres.shapes.RECTANGLE : pres.shapes.ROUNDED_RECTANGLE, Object.assign({ x, y, w, h, fill: { color: fill }, line: { color: o.line || fill, width: o.lw || 0.75 }, objectName: name }, o.rect ? {} : { rectRadius: o.r ?? 0.12 }, o.shadow ? { shadow: { type: "outer", color: "000000", blur: 8, offset: 2, angle: 90, opacity: 0.18 } } : {}));
}
function circleIcon(s, data, x, y, d, fill, name) {
  s.addShape(pres.shapes.OVAL, { x, y, w: d, h: d, fill: { color: fill }, line: { color: fill }, objectName: name + " circulo" });
  const p = d * 0.24;
  s.addImage({ data, x: x + p, y: y + p, w: d - 2 * p, h: d - 2 * p, objectName: name + " icono" });
}
function chip(s, text, x, y, w, h, fill, color, fs = 10, name = "Chip") {
  box(s, x, y, w, h, fill, name, { r: 0.06 });
  txt(s, text, { x: x + 0.04, y, w: w - 0.08, h, fontSize: fs, color, align: "center", valign: "middle", bold: true });
}
function tag(s, text, x, y, w = 2.6) { // rótulo «ilustrativo»
  box(s, x, y, w, 0.32, "FFF6CC", "Rotulo ilustrativo", { line: AMBAR, r: 0.06 });
  txt(s, text, { x, y, w, h: 0.32, fontSize: 11, bold: true, color: "7A5800", align: "center", valign: "middle" });
}
function arrow(s, x1, y1, x2, y2, color, name, w = 2.5) {
  // Ancho/alto negativos dañan el archivo: se voltea la línea en su lugar
  const flipH = x2 < x1, flipV = y2 < y1;
  s.addShape(pres.shapes.LINE, { x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1), flipH, flipV, line: { color, width: w, endArrowType: "triangle" }, objectName: name });
}
function browser(s, x, y, w, h, titulo) {
  box(s, x, y, w, h, H.lt1, "Ventana", { line: "C9D2DC", r: 0.08, shadow: true });
  box(s, x, y, w, 0.36, "E9EDF1", "Barra ventana", { rect: true, line: "E9EDF1" });
  ["F26B5B", "F5BF4F", "61C454"].forEach((c, i) => s.addShape(pres.shapes.OVAL, { x: x + 0.15 + i * 0.2, y: y + 0.11, w: 0.13, h: 0.13, fill: { color: c }, line: { color: c }, objectName: "Boton ventana" }));
  txt(s, titulo, { x: x + 0.9, y: y + 0.03, w: w - 1.2, h: 0.3, fontSize: 11, color: C.accent5, valign: "middle" });
}
function phone(s, x, y, w, h) {
  box(s, x, y, w, h, "101820", "Telefono marco", { r: 0.3, shadow: true });
  box(s, x + 0.1, y + 0.1, w - 0.2, h - 0.2, H.lt2, "Telefono pantalla", { r: 0.22 });
  box(s, x + w / 2 - 0.45, y + 0.16, 0.9, 0.12, "101820", "Telefono camara", { r: 0.06 });
}
function noteLine(s, text, y = 6.55) { txt(s, text, { x: 0.6, y, w: 12.1, h: 0.35, fontSize: 11, color: C.accent5, italic: true }); }
const chartTxt = { catAxisLabelFontFace: "+mn-lt", valAxisLabelFontFace: "+mn-lt", dataLabelFontFace: "+mn-lt", titleFontFace: "+mn-lt", legendFontFace: "+mn-lt" };

(async () => {
  const I = {};
  const icons = {
    excel: "FaFileExcel", grupo: "FaUserGroup", reloj: "FaHourglassHalf", doble: "FaArrowsRotate", semana: "FaCalendarWeek", dia: "FaCalendarDay",
    movil: "FaMobileScreen", campana: "FaBell", dinero: "FaSackDollar", brote: "FaSeedling", tractor: "FaTractor", gota: "FaDroplet",
    jeringa: "FaSyringe", diesel: "FaGasPump", factura: "FaFileInvoiceDollar", lista: "FaListCheck", bicho: "FaBug", ok: "FaCircleCheck",
    gente: "FaPeopleGroup", base: "FaDatabase", pc: "FaDesktop", nube: "FaCloud", acuerdo: "FaHandshake", escudo: "FaShieldHalved",
    grafica: "FaChartColumn", ruta: "FaRoute", tablero: "FaClipboardList", alerta: "FaTriangleExclamation", enlace: "FaLink", linea: "FaChartLine",
    mazo: "FaGavel",
  };
  for (const [k, v] of Object.entries(icons)) { I[k] = await icon(v); I[k + "V"] = await icon(v, H.dk2); I[k + "N"] = await icon(v, H.accent3); }
  const LOGO = await logo();

  const R = D.ruta, SR = D.siembra_real, SAP = D.sap, TR = D.turnos, LTP = D.ltp, MOT = D.motores;
  const avance = (SR.mz / R.mz) * 100;
  const zonas = Object.keys(R.mz_zona).length;
  const colmenas = R.mz * 7;
  const costoMz = SAP.gasto / R.mz;

  // =================== 1. PORTADA ===================
  section("Propuesta");
  let s = slide("Portada", "Planificador de actividades de campo", "Lo planificado, lo hecho y lo que costó: por lote, por día y por jefe, en una sola pantalla.");
  txt(s, "Propuesta a la gerencia · Agropecuaria Montelíbano · Torre de Control · noviembre 2026", { x: 0.7, y: 5.75, w: 7.6, h: 0.4, fontSize: 14, color: C.background1 });
  s.addShape(pres.shapes.OVAL, { x: 8.75, y: 1.15, w: 4.0, h: 4.0, fill: { color: H.lt1 }, line: { color: H.accent1, width: 4 }, objectName: "Logo fondo" });
  s.addImage({ data: LOGO, x: 9.25, y: 1.65, w: 3.0, h: 3.0, objectName: "Logo", altText: "Logo de la plataforma" });
  [["semana", H.accent1], ["movil", H.accent2], ["dinero", H.accent3], ["campana", H.accent4]].forEach(([k, c], i) => circleIcon(s, I[k], 8.85 + i * 1.0, 5.55, 0.75, c, "Portada " + k));
  s.addNotes("Venimos a proponer el planificador de actividades de campo: una sola pantalla donde se ve lo que está planificado, lo que se hizo y lo que costó, por lote, por día y por jefe. Es la pieza que conecta lo que ya construimos.");

  // =================== 2. PROBLEMA ===================
  s = slide("Contenido", "Hoy el plan, la ejecución y el costo viven en lugares separados");
  const prob = [
    ["excel", "El plan está en Excel", n0(LTP.filas), "líneas en el LTP de la temporada: imposible de leer en una reunión"],
    ["grupo", "Cada jefe por su lado", `${zonas} zonas · ${TR.filas} turnos`, "sin una programación común de la semana"],
    ["reloj", "El costo se ve tarde", `Lps ${mill(SAP.gasto)} M`, "ya gastados según SAP y sin compararlos con el plan"],
    ["doble", "Nada se cruza solo", "Excel · Loop · SAP", "la misma labor se anota en varios lugares"],
  ];
  prob.forEach(([ic, t, big, d], i) => {
    const x = 0.6 + i * 3.08;
    box(s, x, 1.55, 2.88, 4.15, H.lt2, "Problema " + (i + 1));
    circleIcon(s, I[ic], x + 0.3, 1.85, 0.8, i === 2 ? H.accent3 : H.dk2, "Problema " + (i + 1));
    txt(s, t, { x: x + 0.3, y: 2.85, w: 2.4, h: 0.5, fontSize: 18, bold: true, color: C.text2 });
    txt(s, big, { x: x + 0.3, y: 3.45, w: 2.45, h: 0.75, fontSize: big.length > 12 ? 24 : 30, bold: true, color: i === 2 ? C.accent3 : C.text1, fontFace: THEME.headFontFace, valign: "middle" });
    txt(s, d, { x: x + 0.3, y: 4.3, w: 2.4, h: 1.2, fontSize: 14, color: C.accent5 });
  });
  box(s, 0.6, 5.95, 12.1, 0.75, NARANJA_SUAVE, "Consecuencia");
  txt(s, [{ text: "Resultado: ", options: { bold: true, color: C.accent3 } }, { text: "nos enteramos del atraso o del sobrecosto cuando ya no se puede corregir." }], { x: 0.9, y: 5.95, w: 11.6, h: 0.75, fontSize: 18, valign: "middle" });
  s.addNotes(`Hoy el plan vive en un Excel de ${n0(LTP.filas)} líneas, cada jefe programa por su lado y el gasto lo vemos en SAP cuando ya se contabilizó: llevamos Lps ${mill(SAP.gasto)} millones en la temporada y no tenemos contra qué compararlos a tiempo. Fuente: LTP 2026-2027, Turnos /TR02 y salidas SAP en AGL.`);

  // =================== 3. VISIÓN ===================
  s = slide("Seccion", "Una sola pantalla para planificar, ejecutar y costear cada actividad del campo", "Por lote y turno, por día y semana, por jefe y zona; con aviso al teléfono cuando algo se desvía.");
  [["semana", "Planificar"], ["movil", "Ejecutar"], ["dinero", "Costear"], ["campana", "Alertar"]].forEach(([k, t], i) => {
    circleIcon(s, I[k], 0.8 + i * 2.6, 5.05, 0.85, [H.accent1, H.accent2, H.accent3, H.accent4][i], "Vision " + t);
    txt(s, t, { x: 1.8 + i * 2.6, y: 5.05, w: 1.6, h: 0.85, fontSize: 19, bold: true, color: C.background1, valign: "middle" });
  });
  s.addNotes("La visión en una frase: una sola pantalla para planificar, ejecutar y costear cada actividad del campo, con aviso al teléfono cuando algo se desvía.");

  // =================== 4. LO QUE YA TENEMOS ===================
  section("Lo que ya existe");
  s = slide("Contenido", "La base ya está construida y en uso: el planificador la conecta");
  const hechos = [
    ["brote", "Plan de Siembra", `${R.siembras} siembras · ${n0(R.mz)} mz`],
    ["gota", "Turnos de riego", `${TR.filas} turnos · ${n0(TR["sum_Área Total (mz)"])} mz`],
    ["brote", "Trasplante", `${n1(SR.mz)} mz sembradas`],
    ["tablero", "LTP Insumos", `${n0(LTP.filas)} líneas · ${LTP.materiales} materiales`],
    ["factura", "Órdenes y salidas SAP", `${n0(SAP.partidas)} partidas · ${SAP.ordenes} órdenes`],
    ["gota", "Fertirriego en campo", "En producción"],
    ["jeringa", "Inyección por lote", "En producción"],
    ["diesel", "Motores", `${MOT.registros} registros · ${n0(MOT.galones)} gal`],
    ["tractor", "Mecanización", "En producción"],
    ["linea", "Plan contra hecho", "Primera versión lista"],
    ["campana", "Alertas al teléfono", "Construidas"],
  ];
  txt(s, "YA TENEMOS", { x: 0.6, y: 1.35, w: 4, h: 0.3, fontSize: 12, bold: true, color: C.text2 });
  hechos.forEach(([ic, t, d], i) => {
    const col = i % 4, row = Math.floor(i / 4);
    const x = 0.6 + col * 2.08, y = 1.72 + row * 1.6;
    box(s, x, y, 1.95, 1.45, VERDE_SUAVE, "Modulo " + t);
    circleIcon(s, I[ic], x + 0.15, y + 0.15, 0.5, H.dk2, "Modulo " + t);
    s.addImage({ data: I.okV, x: x + 1.55, y: y + 0.12, w: 0.28, h: 0.28, objectName: "Hecho " + t });
    txt(s, t, { x: x + 0.15, y: y + 0.72, w: 1.7, h: 0.32, fontSize: 13, bold: true, color: C.text2 });
    txt(s, d, { x: x + 0.15, y: y + 1.03, w: 1.75, h: 0.35, fontSize: 11, color: C.text1 });
  });
  box(s, 9.1, 1.35, 3.6, 5.05, NARANJA_SUAVE, "Falta");
  txt(s, "LO QUE FALTA (ESTA PROPUESTA)", { x: 9.35, y: 1.5, w: 3.2, h: 0.3, fontSize: 12, bold: true, color: C.accent3 });
  ["Programación semanal y diaria", "Costos: plan contra real", "Labores Culturales (nuevo)", "Registro de Polinización", "Checklist de Fertirriego", "Reunión del sábado: acuerdos y asistencia"].forEach((t, i) => {
    const y = 1.95 + i * 0.73;
    s.addShape(pres.shapes.OVAL, { x: 9.35, y: y + 0.06, w: 0.38, h: 0.38, fill: { color: H.lt1 }, line: { color: H.accent3, width: 2 }, objectName: "Falta " + (i + 1) });
    txt(s, String(i + 1), { x: 9.35, y: y + 0.06, w: 0.38, h: 0.38, fontSize: 12, bold: true, color: C.accent3, align: "center", valign: "middle" });
    txt(s, t, { x: 9.88, y, w: 2.75, h: 0.55, fontSize: 14, color: C.text1, valign: "middle" });
  });
  noteLine(s, "Cifras reales de la temporada 2026-2027 en AGL al 25-nov-2026 (Plan de Siembra, /TR02, Siembra Diaria, LTP, salidas SAP KOB1, Motores).");
  s.addNotes(`Casi todo lo que el planificador necesita ya existe y tiene datos reales: ${R.siembras} siembras planificadas con ${n0(R.mz)} manzanas, ${TR.filas} turnos de riego, ${n1(SR.mz)} manzanas ya sembradas (${n1(avance)} % del plan), ${n0(SAP.partidas)} partidas de gasto de SAP. Lo que falta es conectarlo y agregar seis piezas, de las cuales solo Labores Culturales es realmente nueva.`);

  // =================== 5. EN UNA IMAGEN ===================
  section("La propuesta");
  s = slide("Contenido", "El planificador en una imagen: del plan al costo sin capturar dos veces");
  const flujo = [
    ["tablero", "Plan del ciclo", "Automático: siembra + LTP + turnos", H.dk2],
    ["semana", "Semana", "Se ajusta el sábado, en grupo", H.dk2],
    ["dia", "Día", "El jefe de zona acomoda su día", H.dk2],
    ["movil", "Ejecución", "Lo hecho llega solo de cada módulo", H.accent2],
    ["dinero", "Costo", "SAP, jornales, combustible, insumos", H.accent3],
    ["campana", "Alerta", "Atraso o sobrecosto al teléfono", ROJO],
  ];
  flujo.forEach(([ic, t, d, c], i) => {
    const x = 0.75 + i * 2.05;
    circleIcon(s, I[ic], x + 0.3, 1.75, 1.15, c, "Flujo " + t);
    if (i < flujo.length - 1) arrow(s, x + 1.55, 2.33, x + 2.25, 2.33, "9AA8B5", "Flecha flujo " + i);
    txt(s, t, { x: x - 0.1, y: 3.05, w: 1.95, h: 0.45, fontSize: 19, bold: true, color: C.text2, align: "center" });
    txt(s, d, { x: x - 0.05, y: 3.5, w: 1.85, h: 0.85, fontSize: 14, color: C.accent5, align: "center" });
  });
  // retorno
  s.addShape(pres.shapes.LINE, { x: 11.6, y: 4.5, w: 0, h: 0.35, line: { color: ROJO, width: 2, dashType: "dash" }, objectName: "Retorno 1" });
  s.addShape(pres.shapes.LINE, { x: 3.18, y: 4.85, w: 8.42, h: 0, line: { color: ROJO, width: 2, dashType: "dash" }, objectName: "Retorno 2" });
  s.addShape(pres.shapes.LINE, { x: 3.18, y: 4.5, w: 0, h: 0.35, line: { color: ROJO, width: 2, dashType: "dash", beginArrowType: "triangle" }, objectName: "Retorno 3" });
  txt(s, "La desviación se corrige en la siguiente programación", { x: 4.6, y: 4.92, w: 5.6, h: 0.35, fontSize: 13, italic: true, color: ROJO, align: "center" });
  box(s, 0.6, 5.55, 12.1, 0.95, H.lt2, "Emparejamiento");
  circleIcon(s, I.enlace, 0.85, 5.7, 0.65, H.dk2, "Emparejamiento");
  txt(s, [{ text: "Emparejamiento automático: ", options: { bold: true, color: C.text2 } }, { text: "lote o turno + tipo de actividad + fecha. La plataforma mide los días de diferencia contra el DDT del plan; el jefe solo explica la causa." }], { x: 1.75, y: 5.55, w: 10.8, h: 0.95, fontSize: 16, valign: "middle" });
  s.addNotes("Así funciona: el plan del ciclo se arma solo con la siembra, el LTP y los turnos. El sábado se ajusta la semana; cada jefe acomoda su día. Lo hecho llega solo desde Fertirriego, Inyección, Motores, Labores y SAP, sin volver a capturarlo. Se le pone costo y, si algo se atrasa o se pasa, sale una alerta al teléfono y se corrige en la siguiente programación.");

  // =================== 6. SEMANA ===================
  s = slide("Contenido", "Semana: lo que toca en cada turno, listo para la reunión del sábado");
  browser(s, 0.6, 1.4, 12.1, 4.95, "AGL › Planificador › Semana 49 (30 nov – 5 dic) · Todas las zonas");
  const kp = [["142", "actividades", C.text1], ["118", "hechas", VERDE], ["15", "con atraso", C.accent3], ["9", "sin hacer", ROJO], ["Lps 1.2 M", "costo plan", C.text1]];
  kp.forEach(([v, l, c], i) => {
    const x = 0.85 + i * 2.0;
    txt(s, v, { x, y: 1.88, w: 1.9, h: 0.45, fontSize: 22, bold: true, color: c, fontFace: THEME.headFontFace });
    txt(s, l, { x, y: 2.3, w: 1.9, h: 0.28, fontSize: 11, color: C.accent5 });
  });
  tag(s, "Maqueta · cifras ilustrativas", 9.85, 1.92, 2.65);
  const dias = ["Lun 30", "Mar 1", "Mié 2", "Jue 3", "Vie 4", "Sáb 5"];
  const gx = 0.8, gy = 2.75, cw0 = 2.0, cw = 1.6, rh = 0.6;
  box(s, gx, gy, cw0 + 6 * cw, 0.38, H.lt2, "Encabezado grilla", { rect: true });
  txt(s, "Turno · jefe", { x: gx + 0.08, y: gy, w: cw0, h: 0.38, fontSize: 11, bold: true, color: C.text2, valign: "middle" });
  dias.forEach((d, i) => txt(s, d, { x: gx + cw0 + i * cw, y: gy, w: cw, h: 0.38, fontSize: 11, bold: true, color: C.text2, align: "center", valign: "middle" }));
  const filas = [
    ["T1002-T01 · Zona 2A", [[0, "Fert. DDT 31", "h"], [2, "Fito T500", "h"], [4, "Inyección", "a"]]],
    ["T1002-T05 · Zona 2A", [[1, "Fert. DDT 24", "h"], [3, "Quitar manta", "p"], [5, "Fert. DDT 28", "f"]]],
    ["T1003-T12 · Zona 3B", [[0, "Colmenas", "h"], [2, "Fito T501", "n"], [4, "Rotoneado", "e"]]],
    ["T1001-T08 · Zona 1", [[1, "Platillo", "h"], [3, "Fert. DDT 12", "a"], [5, "Drench", "f"]]],
    ["T1003-T20 · Zona 3A", [[0, "Fert. DDT 5", "h"], [2, "Emplasticado", "h"], [4, "Fito T502", "f"]]],
  ];
  const est = { h: [VERDE_SUAVE, VERDE], a: [NARANJA_SUAVE, "B04A0D"], n: ["F9DEDC", ROJO], p: ["FFF4C2", "7A5800"], e: [TURQ_SUAVE, "00756C"], f: ["EEF1F4", "4A5866"] };
  filas.forEach(([t, acts], r) => {
    const y = gy + 0.42 + r * rh;
    s.addShape(pres.shapes.LINE, { x: gx, y: y + rh - 0.02, w: cw0 + 6 * cw, h: 0, line: { color: H.accent6, width: 0.75 }, objectName: "Linea fila" });
    txt(s, t, { x: gx + 0.08, y, w: cw0 - 0.1, h: rh - 0.06, fontSize: 11, color: C.text1, valign: "middle" });
    acts.forEach(([d, a, e]) => chip(s, a, gx + cw0 + d * cw + 0.08, y + 0.1, cw - 0.16, rh - 0.24, est[e][0], est[e][1], 10, "Actividad " + a));
  });
  [["Hecha", "h"], ["Con atraso", "a"], ["Parcial", "p"], ["Sin hacer", "n"], ["Extra", "e"], ["Programada", "f"]].forEach(([l, e], i) => chip(s, l, 0.6 + i * 1.7, 6.5, 1.55, 0.32, est[e][0], est[e][1], 11, "Leyenda " + l));
  s.addNotes("Esta es la pantalla de la semana. Cada fila es un turno con su jefe, cada columna un día, y cada cuadro una actividad con su color: hecha, con atraso, parcial, sin hacer o extra. Arriba, el resumen y el costo planificado de la semana. Es lo que se proyecta el sábado. Las cifras son ilustrativas.");

  // =================== 7. DÍA DEL JEFE ===================
  s = slide("Contenido", "El día del jefe de zona: su lista en el teléfono, y lo hecho se marca solo");
  phone(s, 0.9, 1.35, 3.25, 5.5);
  txt(s, "Hoy · jue 3 dic", { x: 1.2, y: 1.7, w: 2.6, h: 0.35, fontSize: 15, bold: true, color: C.text2 });
  txt(s, "Zona 2A · 6 actividades", { x: 1.2, y: 2.03, w: 2.6, h: 0.3, fontSize: 11, color: C.accent5 });
  [["Fert. DDT 24 · T1002-T05", "Hecha · llegó de Fertirriego", "h"], ["Quitar manta · 1002-050", "Parcial · 6 de 12 mz", "p"], ["Fito T500 · T1002-T01", "Atraso +1 día", "a"], ["Inyección · 1002-010", "Programada 14:00", "f"], ["Rotoneado · 1002-110", "Extra · por lluvia", "e"]].forEach(([t, d, e], i) => {
    const y = 2.45 + i * 0.8;
    box(s, 1.15, y, 2.75, 0.7, H.lt1, "Tarea movil " + (i + 1), { line: H.accent6, r: 0.08 });
    s.addShape(pres.shapes.OVAL, { x: 1.27, y: y + 0.24, w: 0.22, h: 0.22, fill: { color: est[e][1] }, line: { color: est[e][1] }, objectName: "Estado movil " + (i + 1) });
    txt(s, t, { x: 1.6, y: y + 0.07, w: 2.25, h: 0.3, fontSize: 11, bold: true, color: C.text1 });
    txt(s, d, { x: 1.6, y: y + 0.37, w: 2.25, h: 0.27, fontSize: 10, color: est[e][1] });
  });
  tag(s, "Maqueta · datos ilustrativos", 5.2, 6.93, 3.05);
  const pts = [
    ["semana", "Toma la semana y acomoda su día", "Lo programado el sábado aparece solo; agrega lo que surja en el campo."],
    ["enlace", "Lo hecho llega solo", "Fertirriego, Inyección, Motores, Labores y SAP lo marcan sin volver a capturar."],
    ["alerta", "Lo que no se hizo pide una razón", "Un toque: lluvia, falta de personal, de producto, de máquina…"],
    ["movil", "Funciona sin señal", "Igual que Fertirriego: guarda en el teléfono y envía al volver la señal."],
  ];
  pts.forEach(([ic, t, d], i) => {
    const y = 1.55 + i * 1.28;
    circleIcon(s, I[ic], 5.0, y, 0.75, i === 2 ? H.accent3 : H.dk2, "Punto dia " + i);
    txt(s, t, { x: 6.0, y: y - 0.02, w: 6.7, h: 0.42, fontSize: 19, bold: true, color: C.text2 });
    txt(s, d, { x: 6.0, y: y + 0.42, w: 6.7, h: 0.65, fontSize: 15, color: C.text1 });
  });
  s.addNotes("El jefe de zona ve su día en el teléfono. No tiene que marcar lo que ya se registró en otro módulo: llega solo. Solo explica, con un toque, por qué algo no se hizo. Y funciona sin señal, como Fertirriego.");

  // =================== 8. PLAN VS EJECUTADO ===================
  s = slide("Contenido", "Plan contra ejecutado: cumplimiento, días de atraso y extras con su razón");
  const sem = [["Hecha a tiempo", "72 %", VERDE, VERDE_SUAVE], ["Con atraso", "12 %", "B04A0D", NARANJA_SUAVE], ["Parcial", "8 %", "7A5800", "FFF4C2"], ["Sin hacer", "5 %", ROJO, "F9DEDC"], ["Extra", "3 %", "00756C", TURQ_SUAVE]];
  sem.forEach(([l, v, c, f], i) => {
    const x = 0.6 + i * 1.62;
    box(s, x, 1.5, 1.5, 1.35, f, "Semaforo " + l);
    txt(s, v, { x: x + 0.12, y: 1.6, w: 1.3, h: 0.65, fontSize: 30, bold: true, color: c, fontFace: THEME.headFontFace });
    txt(s, l, { x: x + 0.12, y: 2.27, w: 1.3, h: 0.45, fontSize: 13, color: c, bold: true });
  });
  tag(s, "Cifras ilustrativas", 0.6, 3.0, 2.0);
  const filasT = [
    ["Actividad · turno", "Plan", "Real", "Días", "Razón"],
    ["Fert. DDT 24 · T1002-T05", "1 dic", "1 dic", "0", "—"],
    ["Fito T500 · T1002-T01", "2 dic", "3 dic", "+1", "Viento"],
    ["Quitar manta · 1002-050", "3 dic", "3 dic", "0", "Parcial: 6 de 12 mz"],
    ["Fito T501 · T1003-T12", "2 dic", "—", "—", "Falta de producto"],
    ["Rotoneado · 1002-110", "—", "4 dic", "Extra", "Lluvia anterior"],
  ];
  s.addTable(filasT.map((r, i) => r.map((c, j) => ({ text: c, options: i === 0 ? { bold: true, color: C.background1, fill: { color: H.dk2 }, fontSize: 13 } : { fontSize: 13, color: j === 3 && c.startsWith("+") ? C.accent3 : C.text1, bold: j === 3, fill: { color: i % 2 ? H.lt1 : H.lt2 } } }))),
    { x: 0.6, y: 3.45, w: 8.05, colW: [2.75, 0.9, 0.9, 0.8, 2.7], rowH: 0.45, border: { type: "solid", pt: 0.5, color: H.accent6 }, valign: "middle", margin: [0, 0.08, 0, 0.08], fontFace: THEME.bodyFontFace, objectName: "Tabla plan vs real" });
  box(s, 9.0, 1.5, 3.7, 4.95, H.dk2, "Hallazgo real");
  txt(s, "PRUEBA CON DATOS REALES", { x: 9.25, y: 1.7, w: 3.3, h: 0.3, fontSize: 12, bold: true, color: C.accent1 });
  txt(s, "158", { x: 9.25, y: 2.05, w: 3.3, h: 0.8, fontSize: 46, bold: true, color: C.background1, fontFace: THEME.headFontFace });
  txt(s, "líneas programadas en 28 turnos, semana 16–22 nov (AGL /PL01)", { x: 9.25, y: 2.85, w: 3.25, h: 0.75, fontSize: 14, color: C.background1 });
  txt(s, "Casi todas salen «Parcial»: el LTP pide 9–10 productos por DDT y en campo se registran 2–3.", { x: 9.25, y: 3.75, w: 3.25, h: 1.3, fontSize: 15, color: C.background1 });
  txt(s, "Ya mide lo que antes no veíamos.", { x: 9.25, y: 5.3, w: 3.25, h: 0.8, fontSize: 15, bold: true, color: C.accent4 });
  s.addNotes("Así se ve el cumplimiento: cuánto se hizo a tiempo, con atraso, parcial, sin hacer y lo extra, siempre con la razón. Los porcentajes de la izquierda son ilustrativos. A la derecha, lo real: la primera versión, probada con la semana del 16 al 22 de noviembre, ya cruzó 158 líneas en 28 turnos y mostró que el campo registra 2 o 3 productos de los 9 o 10 que pide el LTP. Esa es una decisión que tenemos que tomar.");

  // =================== 9. COSTO REAL ===================
  section("Costos");
  s = slide("Contenido", `El gasto real ya lo tenemos: Lps ${mill(SAP.gasto)} millones registrados en SAP esta temporada`);
  const mesesN = { "03": "Mar", "04": "Abr", "05": "May", "06": "Jun", "07": "Jul", "08": "Ago", "09": "Sep", "10": "Oct", "11": "Nov" };
  const meses = Object.keys(SAP.por_mes).filter((m) => m.startsWith("2026")).sort();
  s.addChart(pres.charts.BAR, [{ name: "Gasto (millones Lps)", labels: meses.map((m) => mesesN[m.slice(5)]), values: meses.map((m) => Math.round(SAP.por_mes[m] / 1e5) / 10) }], Object.assign({
    x: 0.6, y: 1.45, w: 6.6, h: 4.6, barDir: "col", chartColors: [H.dk2], showTitle: true, title: "Gasto por mes (millones de Lps)", titleFontSize: 14, titleColor: H.dk1,
    showValue: true, dataLabelPosition: "outEnd", dataLabelFontSize: 11, dataLabelColor: H.dk1, dataLabelFormatCode: "0.0",
    catAxisLabelColor: H.accent5, valAxisLabelColor: H.accent5, catAxisLabelFontSize: 12, valAxisLabelFontSize: 11, valAxisLabelFormatCode: "0",
    valGridLine: { color: "E2E8F0", size: 0.5 }, catGridLine: { style: "none" }, showLegend: false, barGapWidthPct: 45, objectName: "Grafica gasto por mes",
  }, chartTxt));
  const grupos = Object.entries(SAP.por_grupo).filter(([, v]) => v > 0);
  s.addChart(pres.charts.BAR, [{ name: "Gasto", labels: grupos.map(([g]) => g), values: grupos.map(([, v]) => Math.round(v / 1e5) / 10) }], Object.assign({
    x: 7.45, y: 1.45, w: 5.25, h: 3.55, barDir: "bar", chartColors: [H.accent3], showTitle: true, title: "Por tipo de gasto (millones de Lps)", titleFontSize: 14, titleColor: H.dk1,
    showValue: true, dataLabelPosition: "outEnd", dataLabelFontSize: 11, dataLabelColor: H.dk1, dataLabelFormatCode: "0.0",
    catAxisLabelColor: H.accent5, valAxisHidden: true, catAxisLabelFontSize: 12, catAxisOrientation: "maxMin",
    valGridLine: { style: "none" }, catGridLine: { style: "none" }, showLegend: false, barGapWidthPct: 40, objectName: "Grafica gasto por grupo",
  }, chartTxt));
  box(s, 7.45, 5.15, 5.25, 0.9, NARANJA_SUAVE, "Lo que falta");
  txt(s, [{ text: "Lo que falta: ", options: { bold: true, color: C.accent3 } }, { text: "saber contra qué plan compararlo, por actividad y por lote, a tiempo." }], { x: 7.65, y: 5.15, w: 4.9, h: 0.9, fontSize: 15, valign: "middle" });
  noteLine(s, `Fuente: salidas SAP (KOB1) en AGL /OS01, elementos PEP de la temporada 2026-2027: ${n0(SAP.partidas)} partidas, ${SAP.ordenes} órdenes, sin liquidaciones; corte 25-nov-2026 (noviembre parcial).`, 6.3);
  s.addNotes(`Esto es real: Lps ${mill(SAP.gasto)} millones de gasto contabilizado en SAP para la temporada, por mes y por tipo. Insumos y maquinaria son lo más grande. El dato existe; lo que no tenemos es contra qué compararlo a tiempo. Eso es lo que agrega el planificador.`);

  // =================== 10. COSTOS PLAN VS REAL (ESTRELLA) ===================
  s = slide("Contenido", "Costos: plan contra real, con desviación y proyección al cierre");
  tag(s, "Maqueta · cifras ilustrativas", 10.05, 0.97, 2.65);
  const kc = [["Plan a la fecha", "Lps 41.8 M", C.text1], ["Real a la fecha", "Lps 44.5 M", C.text1], ["Desviación", "+6.5 %", C.accent3], ["Costo por mz", "Lps 24,400", C.text1], ["Proyección al cierre", "+4.1 %", C.accent3]];
  kc.forEach(([l, v, c], i) => {
    const x = 0.6 + i * 2.45;
    box(s, x, 1.4, 2.3, 1.1, H.lt2, "KPI costo " + l);
    txt(s, l, { x: x + 0.15, y: 1.48, w: 2.05, h: 0.3, fontSize: 12, color: C.accent5 });
    txt(s, v, { x: x + 0.15, y: 1.8, w: 2.05, h: 0.6, fontSize: 24, bold: true, color: c, fontFace: THEME.headFontFace, valign: "middle" });
  });
  const sems = ["S44", "S45", "S46", "S47", "S48", "S49", "S50", "S51", "S52"];
  s.addChart(pres.charts.LINE, [
    { name: "Plan", labels: sems, values: [30, 32.5, 35, 37.6, 40, 42, 44.5, 47, 49.5] },
    { name: "Real", labels: sems, values: [31, 34, 36.8, 39.9, 42.6, null, null, null, null] },
    { name: "Proyección", labels: sems, values: [null, null, null, null, 42.6, 44.8, 47, 49.2, 51.5] },
  ], Object.assign({
    x: 0.6, y: 2.7, w: 6.4, h: 3.55, chartColors: [H.accent5, H.dk2, H.accent3], lineSize: 3, lineDataSymbol: "none",
    showTitle: true, title: "Costo acumulado (millones de Lps)", titleFontSize: 14, titleColor: H.dk1,
    showLegend: true, legendPos: "b", legendFontSize: 12, legendColor: H.dk1, catAxisLabelColor: H.accent5, valAxisLabelColor: H.accent5, catAxisLabelFontSize: 11, valAxisLabelFontSize: 11,
    valGridLine: { color: "E2E8F0", size: 0.5 }, catGridLine: { style: "none" }, valAxisMinVal: 25, objectName: "Grafica costo acumulado",
  }, chartTxt));
  txt(s, "Mayores desviaciones de la semana", { x: 7.3, y: 2.7, w: 5.4, h: 0.35, fontSize: 14, bold: true, color: C.text2 });
  const desv = [["Actividad · lote", "Plan", "Real", "Desv."], ["Fito T500 · 1002-010", "18,200", "24,900", "+37 %"], ["Trasplante · 1003-320", "96,000", "112,300", "+17 %"], ["Fert. DDT 24 · T1002-T05", "41,500", "45,100", "+9 %"], ["Combustible · Papalon", "12,800", "11,900", "−7 %"]];
  s.addTable(desv.map((r, i) => r.map((c, j) => ({ text: c, options: i === 0 ? { bold: true, color: C.background1, fill: { color: H.dk2 }, fontSize: 12, align: j ? "right" : "left" } : { fontSize: 12, align: j ? "right" : "left", bold: j === 3, color: j === 3 ? (c.startsWith("+") ? C.accent3 : VERDE) : C.text1, fill: { color: i % 2 ? H.lt1 : H.lt2 } } }))),
    { x: 7.3, y: 3.1, w: 5.4, colW: [2.45, 1.0, 1.0, 0.95], rowH: 0.4, border: { type: "solid", pt: 0.5, color: H.accent6 }, valign: "middle", margin: [0, 0.07, 0, 0.07], fontFace: THEME.bodyFontFace, objectName: "Tabla desviaciones" });
  txt(s, "Ver por:", { x: 7.3, y: 5.35, w: 0.9, h: 0.34, fontSize: 12, bold: true, color: C.text2, valign: "middle" });
  ["Actividad", "Lote/turno", "Zona", "Semana", "Ciclo", "Temporada"].forEach((t, i) => chip(s, t, 8.15 + (i % 3) * 1.5, 5.35 + Math.floor(i / 3) * 0.42, 1.4, 0.34, i === 0 ? H.dk2 : H.lt2, i === 0 ? "FFFFFF" : H.dk1, 11, "Ver por " + t));
  noteLine(s, "Fuentes del costo: plan = cantidades del LTP × precio (MARA/SAP) + jornales × tarifa · real = salidas SAP (KOB1) + jornales registrados + combustible de Motores + insumos de Fertirriego e Inyección.", 6.45);
  s.addNotes("Esta es la pantalla que más valor da. Arriba, el costo planificado a la fecha contra el real, la desviación, el costo por manzana y la proyección al cierre. La gráfica muestra si vamos por encima del plan y hacia dónde vamos. A la derecha, las actividades que más se desvían, y se puede ver por actividad, lote, zona, semana, ciclo o temporada. Todas las cifras de esta lámina son ilustrativas; el real a la fecha coincide con el gasto SAP de la lámina anterior.");

  // =================== 11. PERSONAL ===================
  s = slide("Contenido", "Demanda de personal: cuántos jornales necesitamos, cada semana y en cada zona");
  const ws = Object.keys(R.mz_semana).map(Number).sort((a, b) => (a < 40 ? a + 100 : a) - (b < 40 ? b + 100 : b));
  s.addChart(pres.charts.BAR, [{ name: "Manzanas a sembrar", labels: ws.map((w) => "S" + w), values: ws.map((w) => Math.round(R.mz_semana[w])) }], Object.assign({
    x: 0.6, y: 1.45, w: 8.1, h: 4.75, barDir: "col", chartColors: [H.accent2], showTitle: true, title: "Manzanas a sembrar por semana · Plan de Siembra 2026-2027 (real)", titleFontSize: 14, titleColor: H.dk1,
    showValue: true, dataLabelPosition: "outEnd", dataLabelFontSize: 10, dataLabelColor: H.dk1,
    catAxisLabelColor: H.accent5, valAxisLabelColor: H.accent5, catAxisLabelFontSize: 11, valAxisLabelFontSize: 11,
    valGridLine: { color: "E2E8F0", size: 0.5 }, catGridLine: { style: "none" }, showLegend: false, barGapWidthPct: 35, objectName: "Grafica area por semana",
  }, chartTxt));
  const pico = ws.reduce((a, b) => (R.mz_semana[b] > R.mz_semana[a] ? b : a));
  box(s, 9.0, 1.45, 3.7, 4.75, H.lt2, "Como se calcula");
  txt(s, "Cómo se convierte en jornales", { x: 9.25, y: 1.6, w: 3.3, h: 0.4, fontSize: 16, bold: true, color: C.text2 });
  txt(s, "Área de cada siembra × jornal/mz de cada labor del catálogo, en su DDT.", { x: 9.25, y: 2.05, w: 3.3, h: 0.9, fontSize: 14 });
  txt(s, `Semana pico: S${pico}`, { x: 9.25, y: 3.05, w: 3.3, h: 0.35, fontSize: 14, bold: true, color: C.text2 });
  txt(s, n0(R.mz_semana[pico] * 8), { x: 9.25, y: 3.4, w: 3.3, h: 0.75, fontSize: 40, bold: true, color: C.accent3, fontFace: THEME.headFontFace });
  txt(s, `jornales si cada mz pidiera 8 (${n0(R.mz_semana[pico])} mz × 8)`, { x: 9.25, y: 4.15, w: 3.3, h: 0.6, fontSize: 13, color: C.accent5 });
  tag(s, "8 jornales/mz: ilustrativo", 9.25, 4.85, 2.6);
  txt(s, "Se ve por día, semana, mes, ciclo y zona.", { x: 9.25, y: 5.35, w: 3.3, h: 0.6, fontSize: 13, italic: true });
  noteLine(s, `Fuente: Ruta de Siembra 2026-2027 en AGL: ${R.siembras} siembras, ${n0(R.mz)} mz, ${zonas} zonas. El jornal/mz real saldrá del catálogo de Labores Culturales.`, 6.35);
  s.addNotes(`La gráfica es real: las manzanas que el Plan de Siembra pide sembrar cada semana. Cuando tengamos el catálogo de Labores Culturales con su jornal por manzana, cada barra se convierte en jornales por día, semana y zona. Como ejemplo ilustrativo, a 8 jornales por manzana, la semana pico pediría ${n0(R.mz_semana[pico] * 8)} jornales. Así se contrata con anticipación.`);

  // =================== 12. ACTIVIDADES ===================
  section("Qué cubre");
  s = slide("Contenido", "Cada actividad se compara con su propia fuente de verdad");
  const act = [
    ["Actividad", "Plan viene de", "Lo hecho viene de", "Estado"],
    ["Fertirriego · nutrición", `LTP: ${n0(LTP.categoria.Fertilizantes)} líneas`, "Fertirriego en campo", "Existe"],
    ["Inyección y drench", `LTP: ${LTP.categoria.Inyeccion + LTP.categoria.Drensh} líneas`, "Inyección por lote", "Existe"],
    ["Fitoprotección", `LTP: ${n0(LTP.departamento["Fito-Proteccion"])} líneas`, `Salidas SAP T500–T503 (Lps ${n0(SAP.fito / 1000)} mil)`, "Falta el cruce"],
    ["Mecanización", "Programación del jefe", "Labores (AgroNotificaciones)", "Existe"],
    ["Combustible de motores", "Horas de riego del turno", "Motores y combustible", "Existe"],
    ["Labores Culturales", "Catálogo nuevo por DDT", "Registro del jefe", "Nuevo"],
    ["Polinización", "Plan de Trasplante", "Registro de colmenas", "Nuevo registro"],
    ["Checklist de Fertirriego", "Plantilla fija", "Marcado en la plataforma", "Nuevo"],
  ];
  const colorEst = { "Existe": [VERDE_SUAVE, VERDE], "Falta el cruce": ["FFF4C2", "7A5800"], "Nuevo": [NARANJA_SUAVE, "B04A0D"], "Nuevo registro": [NARANJA_SUAVE, "B04A0D"] };
  s.addTable(act.map((r, i) => r.map((c, j) => ({ text: c, options: i === 0 ? { bold: true, color: C.background1, fill: { color: H.dk2 }, fontSize: 14 } : (j === 3 ? { fontSize: 14, bold: true, color: colorEst[c][1], fill: { color: colorEst[c][0] } } : { fontSize: 14, bold: j === 0, color: j === 0 ? C.text2 : C.text1, fill: { color: i % 2 ? H.lt1 : H.lt2 } }) }))),
    { x: 0.6, y: 1.45, w: 12.1, colW: [3.0, 3.1, 4.0, 2.0], rowH: 0.52, border: { type: "solid", pt: 0.5, color: H.accent6 }, valign: "middle", margin: [0, 0.12, 0, 0.12], fontFace: THEME.bodyFontFace, objectName: "Tabla actividades" });
  noteLine(s, "Fuente: LTP Insumos 2026-2027 (líneas por categoría) y salidas SAP de las tareas T500–T503 (oct–nov 2026). Fitoprotección: SAP contabiliza con retraso; se mide la diferencia en días.", 6.35);
  s.addNotes("Cada actividad se compara con su propia fuente: Fertirriego con lo aplicado en campo, Inyección con su registro por lote, Fitoprotección con las salidas de SAP, Mecanización con Labores y el combustible con Motores. Solo tres cosas son nuevas: Labores Culturales, el registro de Polinización y el checklist.");

  // =================== 13. LABORES CULTURALES Y POLINIZACIÓN ===================
  s = slide("Contenido", "Lo único realmente nuevo: Labores Culturales y el registro de Polinización");
  box(s, 0.6, 1.45, 5.95, 5.0, H.lt2, "Labores Culturales");
  circleIcon(s, I.brote, 0.85, 1.65, 0.75, H.dk2, "Labores");
  txt(s, "Labores Culturales", { x: 1.8, y: 1.7, w: 4.6, h: 0.6, fontSize: 22, bold: true, color: C.text2, valign: "middle" });
  [["Catálogo", "código, labor, DDT, jornal/mz, alcance (cultivo, variedad, zona, lote) y vigencia por temporada"], ["Plan automático", "fecha de trasplante + DDT = fecha; área × jornal/mz = jornales"], ["Registro del jefe", "fecha, personas y área avanzada, desde teléfono o computadora"], ["Resultado", "rendimiento real (jornal/mz) contra el estándar, y costo de mano de obra"]].forEach(([t, d], i) => {
    const y = 2.6 + i * 0.93;
    s.addShape(pres.shapes.OVAL, { x: 0.85, y, w: 0.45, h: 0.45, fill: { color: H.dk2 }, line: { color: H.dk2 }, objectName: "Paso labores " + i });
    txt(s, String(i + 1), { x: 0.85, y, w: 0.45, h: 0.45, fontSize: 14, bold: true, color: C.background1, align: "center", valign: "middle" });
    txt(s, [{ text: t + ": ", options: { bold: true, color: C.text2 } }, { text: d }], { x: 1.45, y: y - 0.05, w: 4.95, h: 0.85, fontSize: 14 });
  });
  box(s, 6.8, 1.45, 5.9, 5.0, H.lt2, "Polinizacion");
  circleIcon(s, I.brote, 7.05, 1.65, 0.75, H.accent4, "Polinizacion");
  txt(s, "Polinización", { x: 8.0, y: 1.7, w: 4.5, h: 0.6, fontSize: 22, bold: true, color: C.text2, valign: "middle" });
  txt(s, "El plan ya existe en Trasplante: entrada al DDT 23, 10 días de polinización, 7 colmenas por manzana. Falta registrar lo que se hizo.", { x: 7.05, y: 2.55, w: 5.45, h: 1.0, fontSize: 14 });
  txt(s, n0(colmenas), { x: 7.05, y: 3.6, w: 5.4, h: 0.85, fontSize: 44, bold: true, color: C.text2, fontFace: THEME.headFontFace });
  txt(s, `colmenas que pide el plan de la temporada (${n0(R.mz)} mz × 7)`, { x: 7.05, y: 4.45, w: 5.4, h: 0.4, fontSize: 14, color: C.accent5 });
  txt(s, [{ text: "Registro nuevo: ", options: { bold: true, color: C.text2 } }, { text: "lote, colmenas que entraron, fecha y área cubierta. Se compara contra la entrada, la salida y las colmenas del plan." }], { x: 7.05, y: 5.0, w: 5.45, h: 1.25, fontSize: 14 });
  s.addNotes(`Labores Culturales es lo único que no existe en ningún lado: un catálogo con el DDT y el jornal por manzana de cada labor, que arma el plan solo y deja al jefe registrar el avance. En Polinización el plan ya está; falta registrar la entrada real de colmenas. Con los parámetros actuales, la temporada pide unas ${n0(colmenas)} colmenas (cálculo: ${n0(R.mz)} mz × 7).`);

  // =================== 14. REUNIÓN DEL SÁBADO ===================
  s = slide("Contenido", "La reunión del sábado en una pantalla: tres momentos y todo queda registrado");
  const reu = [
    ["lista", "1 · Lo hecho, por responsable", ["Cumplimiento de cada jefe de zona", "Atrasos y extras con su razón", "Avance de siembra, Fitoprotección, Polinización", "Costo de la semana contra el plan"], H.dk2],
    ["acuerdo", "2 · Reunión técnica", ["Problemas y observaciones", "Acuerdos con responsable y fecha", "Asistencia", "Los acuerdos pendientes vuelven el sábado siguiente"], H.accent2],
    ["semana", "3 · Programación de la semana", ["Parte del plan del ciclo", "Se ajusta con lo conversado", "Se publica al teléfono de cada jefe", "Queda como base para medir el próximo sábado"], H.accent3],
  ];
  reu.forEach(([ic, t, items, c], i) => {
    const x = 0.6 + i * 4.1;
    box(s, x, 1.45, 3.9, 4.85, H.lt2, "Momento " + (i + 1));
    box(s, x, 1.45, 3.9, 1.05, c, "Momento cabecera " + (i + 1), { r: 0.12 });
    circleIcon(s, I[ic], x + 0.2, 1.6, 0.75, c, "Momento " + (i + 1));
    txt(s, t, { x: x + 1.05, y: 1.45, w: 2.75, h: 1.05, fontSize: 17, bold: true, color: C.background1, valign: "middle" });
    txt(s, items.map((it, k) => ({ text: it, options: { bullet: true, breakLine: k < items.length - 1, paraSpaceAfter: 10 } })), { x: x + 0.25, y: 2.75, w: 3.45, h: 3.4, fontSize: 15 });
    if (i < 2) arrow(s, x + 3.92, 3.9, x + 4.08, 3.9, "9AA8B5", "Flecha reunion " + i, 2);
  });
  noteLine(s, "Hoy los acuerdos viven en Microsoft Loop; la propuesta los trae a la misma pantalla con exportación. Roles: moderador, jefes de zona, de Labores Culturales, de Fitoprotección y de Mecanización.", 6.45);
  s.addNotes("La pantalla sigue el orden real de la reunión: primero se revisa lo hecho por cada responsable, después la parte técnica con acuerdos y asistencia, y al final se programa la semana siguiente, que se publica sola al teléfono de cada jefe.");

  // =================== 15. ALERTAS ===================
  s = slide("Contenido", "Si algo se atrasa o se pasa de costo, el responsable lo sabe en minutos");
  box(s, 0.9, 1.35, 3.25, 5.5, "101820", "Telefono bloqueo", { r: 0.3, shadow: true });
  box(s, 1.0, 1.45, 3.05, 5.3, "1E3A2B", "Pantalla bloqueo", { r: 0.22 });
  txt(s, "6:42", { x: 1.0, y: 1.7, w: 3.05, h: 0.7, fontSize: 36, color: C.background1, align: "center", fontFace: THEME.headFontFace });
  txt(s, "jueves, 3 de diciembre", { x: 1.0, y: 2.38, w: 3.05, h: 0.3, fontSize: 11, color: C.background1, align: "center" });
  [["Atraso · Fito T500", "T1002-T01 lleva 2 días de atraso. Toque para ver."], ["Costo · Trasplante", "1003-320 va 17 % sobre el plan."], ["Combustible", "Papalon-3: diferencia de 45 gal en el tanque."]].forEach(([t, d], i) => {
    const y = 2.95 + i * 1.12;
    box(s, 1.12, y, 2.81, 1.0, "F2F5F3", "Aviso " + (i + 1), { r: 0.1 });
    txt(s, t, { x: 1.25, y: y + 0.08, w: 2.6, h: 0.3, fontSize: 11, bold: true, color: i === 2 ? C.accent2 : C.accent3 });
    txt(s, d, { x: 1.25, y: y + 0.38, w: 2.6, h: 0.58, fontSize: 10, color: C.text1 });
  });
  tag(s, "Maqueta · avisos ilustrativos", 5.2, 6.93, 3.05);
  const al = [
    ["alerta", "Atraso", "Una actividad pasa su DDT sin registro, o se hizo fuera del día del plan."],
    ["dinero", "Desvío de costo", "Una actividad, lote o semana supera el plan en el % que defina gerencia."],
    ["enlace", "Enlace directo al registro", "El aviso abre la pantalla exacta: el lote, el turno, el día."],
    ["escudo", "A quien corresponde", "Según los permisos de cada persona: jefe, zona o estación; sin repetir avisos."],
  ];
  al.forEach(([ic, t, d], i) => {
    const y = 1.5 + i * 1.2;
    circleIcon(s, I[ic], 5.0, y, 0.72, i < 2 ? H.accent3 : H.dk2, "Alerta " + t);
    txt(s, t, { x: 5.95, y: y - 0.02, w: 6.7, h: 0.4, fontSize: 18, bold: true, color: C.text2 });
    txt(s, d, { x: 5.95, y: y + 0.38, w: 6.7, h: 0.65, fontSize: 15 });
  });
  box(s, 5.0, 6.3, 7.7, 0.5, VERDE_SUAVE, "Ya construido");
  txt(s, "Ya construido y probado: avisos push con enlace al registro (Motores y Fertirriego).", { x: 5.2, y: 6.3, w: 7.4, h: 0.5, fontSize: 14, bold: true, color: VERDE, valign: "middle" });
  s.addNotes("Las alertas ya existen para Motores y Fertirriego: llegan al teléfono aunque la app esté cerrada y abren el registro exacto. El planificador agrega dos tipos más: atraso de una actividad y desvío de costo, con el porcentaje que decida la gerencia. El caso de los 45 galones de Papalon-3 es real, tomado del seguimiento de producción.");

  // =================== 16. ARQUITECTURA ===================
  section("Cómo se construye");
  s = slide("Contenido", "Arquitectura simple: AGL guarda y analiza, el teléfono captura, Supabase solo pasa");
  const arq = [
    ["pc", "AGL (oficina)", "Guarda y analiza", ["Catálogos, planes y costos", "Programación semanal y reunión", "Historial único de la empresa"], H.dk2],
    ["nube", "Supabase", "Solo intermediario", ["Lleva lo mínimo y reciente", "Se baja, se verifica y se borra", "Nada se queda ahí"], H.accent5],
    ["movil", "AgroNotificaciones", "Captura en el campo", ["Día del jefe de zona", "Registros, aun sin señal", "Alertas al teléfono"], H.accent2],
  ];
  arq.forEach(([ic, t, sub, items, c], i) => {
    const x = 0.6 + i * 4.2;
    box(s, x, 1.5, 3.7, 4.2, H.lt2, "Caja " + t);
    circleIcon(s, I[ic], x + 1.4, 1.75, 0.9, c, "Caja " + t);
    txt(s, t, { x: x + 0.2, y: 2.8, w: 3.3, h: 0.45, fontSize: 20, bold: true, color: C.text2, align: "center" });
    txt(s, sub, { x: x + 0.2, y: 3.25, w: 3.3, h: 0.35, fontSize: 14, color: c === H.accent5 ? C.accent5 : c === H.dk2 ? C.text2 : C.accent2, align: "center", bold: true });
    txt(s, items.map((it, k) => ({ text: it, options: { bullet: true, breakLine: k < items.length - 1, paraSpaceAfter: 6 } })), { x: x + 0.35, y: 3.8, w: 3.15, h: 1.7, fontSize: 14 });
    if (i < 2) { arrow(s, x + 3.75, 3.35, x + 4.15, 3.35, "9AA8B5", "Flecha arq " + i, 2.5); arrow(s, x + 4.15, 3.75, x + 3.75, 3.75, "9AA8B5", "Flecha arq vuelta " + i, 2.5); }
  });
  box(s, 0.6, 5.95, 12.1, 0.7, H.dk2, "Principio");
  txt(s, "Mismo patrón que Fertirriego, ya probado en producción: un solo registro con identificador único, sin captura doble.", { x: 0.85, y: 5.95, w: 11.6, h: 0.7, fontSize: 16, color: C.background1, valign: "middle", bold: true });
  s.addNotes("No hay que inventar arquitectura: es la misma de Fertirriego, que ya funciona en producción. AGL es el lugar donde se guarda y se analiza todo; el teléfono captura en el campo; Supabase solo transporta y se limpia. Cada registro tiene un identificador único, así no se duplica.");

  // =================== 17. IMPACTO ===================
  s = slide("Contenido", "Qué gana la empresa: decisiones a tiempo y costo bajo control");
  const imp = [
    ["dinero", "Desvío de costo visible", "en 7 días", "hoy: cuando SAP contabiliza"],
    ["ok", "Cumplimiento del plan", "≥ 90 %", "de actividades a tiempo (meta)"],
    ["reloj", "Horas de informes", "14 h/sem", "7 jefes × 2 h (ilustrativo)"],
    ["doble", "Captura doble", "0", "cada labor se anota una vez"],
  ];
  imp.forEach(([ic, t, v, d], i) => {
    const x = 0.6 + i * 3.08;
    box(s, x, 1.45, 2.88, 2.7, H.lt2, "Impacto " + t);
    circleIcon(s, I[ic], x + 0.25, 1.65, 0.62, H.dk2, "Impacto " + t);
    txt(s, t, { x: x + 0.25, y: 2.35, w: 2.45, h: 0.35, fontSize: 14, bold: true, color: C.text2 });
    txt(s, v, { x: x + 0.25, y: 2.7, w: 2.5, h: 0.75, fontSize: 32, bold: true, color: C.accent3, fontFace: THEME.headFontFace, valign: "middle" });
    txt(s, d, { x: x + 0.25, y: 3.5, w: 2.5, h: 0.55, fontSize: 12, color: C.accent5 });
  });
  tag(s, "Metas propuestas e ilustrativas, a validar con gerencia", 0.6, 4.3, 4.6);
  txt(s, "Decisiones que habilita", { x: 0.6, y: 4.8, w: 6, h: 0.4, fontSize: 18, bold: true, color: C.text2 });
  [["gente", "Contratar o mover personal antes del pico"], ["semana", "Reprogramar a tiempo lo que se atrasa"], ["factura", "Frenar o adelantar compras según el plan real"], ["grafica", "Comparar zonas y jefes con la misma vara"]].forEach(([ic, t], i) => {
    const x = 0.6 + (i % 2) * 6.1, y = 5.3 + Math.floor(i / 2) * 0.62;
    circleIcon(s, I[ic], x, y, 0.48, H.accent2, "Decision " + i);
    txt(s, t, { x: x + 0.65, y, w: 5.3, h: 0.48, fontSize: 15, valign: "middle" });
  });
  s.addNotes(`El impacto se mide en cuatro cosas: ver el desvío de costo en una semana y no cuando SAP lo contabiliza; medir el cumplimiento del plan con una meta de 90 % a tiempo; ahorrar las horas que los jefes gastan armando informes (el ejemplo de 14 horas por semana es ilustrativo); y que nada se capture dos veces. Lo más importante son las decisiones: personal, reprogramación, compras y comparación entre zonas. Como referencia real: llevamos Lps ${mill(SAP.gasto)} millones gastados; un punto de desviación son unos Lps ${n0(SAP.gasto / 100 / 1000)} mil.`);

  // =================== 18. HOJA DE RUTA ===================
  s = slide("Contenido", "Hoja de ruta: primero el corazón, con lo que ya existe");
  const fases = [
    ["Fase 1 · El corazón", "Programación semanal y diaria, emparejamiento automático y costos plan contra real con lo existente (LTP, SAP, Fertirriego, Inyección, Motores, Labores).", "Pantallas Semana, Día y Costos; alertas de atraso y costo", H.dk2],
    ["Fase 2 · Labores Culturales", "Catálogo, plan automático y registro del jefe; demanda de personal con gráfica.", "Catálogo cargado y jornales por semana y zona", H.accent2],
    ["Fase 3 · Inyección y Polinización", "Inyección y drench dentro del planificador; registro de colmenas contra el plan.", "Plan contra real de Inyección y Polinización", AMBAR],
    ["Fase 4 · Reunión completa", "Checklist de Fertirriego, acuerdos y asistencia de la reunión del sábado.", "La reunión se hace desde la pantalla", H.accent3],
  ];
  s.addShape(pres.shapes.LINE, { x: 0.9, y: 1.95, w: 11.5, h: 0, line: { color: "C9D2DC", width: 3 }, objectName: "Linea ruta" });
  fases.forEach(([t, d, e, c], i) => {
    const x = 0.6 + i * 3.08;
    s.addShape(pres.shapes.OVAL, { x: x + 0.12, y: 1.72, w: 0.46, h: 0.46, fill: { color: c }, line: { color: H.lt1, width: 2 }, objectName: "Hito " + (i + 1) });
    txt(s, String(i + 1), { x: x + 0.12, y: 1.72, w: 0.46, h: 0.46, fontSize: 14, bold: true, color: C.background1, align: "center", valign: "middle" });
    box(s, x, 2.45, 2.88, 3.85, H.lt2, "Fase " + (i + 1));
    txt(s, t, { x: x + 0.2, y: 2.6, w: 2.5, h: 0.75, fontSize: 17, bold: true, color: C.text2 });
    txt(s, d, { x: x + 0.2, y: 3.38, w: 2.5, h: 1.75, fontSize: 14 });
    txt(s, [{ text: "Entrega: ", options: { bold: true, color: C.text2 } }, { text: e }], { x: x + 0.2, y: 5.2, w: 2.5, h: 1.0, fontSize: 13, color: C.accent5 });
  });
  noteLine(s, "Cada fase termina completa (probada, en producción y con manual) antes de empezar la siguiente. Las fechas se fijan al aprobar el alcance.", 6.45);
  s.addNotes("Proponemos cuatro fases y cada una termina completa antes de pasar a la siguiente. La primera da el mayor valor: programación, emparejamiento y costos con lo que ya existe, sin esperar módulos nuevos. Luego Labores Culturales, después Inyección y Polinización, y al final la reunión completa con checklist, acuerdos y asistencia.");

  // =================== 19. RIESGOS ===================
  s = slide("Contenido", "Riesgos conocidos y cómo los mitigamos");
  const rg = [
    ["Riesgo", "Mitigación"],
    ["El campo registra menos de lo que pide el plan (2–3 de 9–10 productos)", "Definir qué cuenta como «hecho» por tipo de actividad; mostrar «parcial» con detalle"],
    ["SAP contabiliza tarde (Fitoprotección, insumos)", "Medir los días de diferencia; usar consumo de campo como costo anticipado"],
    ["Sin precio en el plan, no hay costo planificado", "Precio estándar de MARA o último precio de SAP, decidido por gerencia"],
    ["Que sea «otro lugar más donde capturar»", "Lo hecho llega solo de cada módulo; el jefe solo explica excepciones"],
    ["Jornal/mz del catálogo sin validar", "Arrancar con el estándar del jefe de Labores y ajustarlo con lo registrado"],
    ["Señal intermitente en el campo", "Captura sin señal, ya probada en Fertirriego y Motores"],
  ];
  s.addTable(rg.map((r, i) => r.map((c, j) => ({ text: c, options: i === 0 ? { bold: true, color: C.background1, fill: { color: H.dk2 }, fontSize: 15 } : { fontSize: 14, color: j === 0 ? C.text2 : C.text1, bold: j === 0, fill: { color: i % 2 ? H.lt1 : H.lt2 } } }))),
    { x: 0.6, y: 1.45, w: 12.1, colW: [5.6, 6.5], rowH: 0.66, border: { type: "solid", pt: 0.5, color: H.accent6 }, valign: "middle", margin: [0, 0.12, 0, 0.12], fontFace: THEME.bodyFontFace, objectName: "Tabla riesgos" });
  s.addNotes("Estos son los riesgos que ya conocemos, varios vistos en la prueba con datos reales, y cómo se mitigan. El más importante es acordar qué cuenta como hecho; el segundo, de dónde sale el precio del plan.");

  // =================== 20. DECISIONES ===================
  section("Decisiones");
  s = slide("Seccion", "Lo que pedimos a la gerencia hoy", null);
  const dec = [
    "Aprobar el planificador y el orden de las cuatro fases.",
    "Definir el precio del plan: estándar de MARA o último precio de SAP; y la tarifa de jornal.",
    "Acordar qué cuenta como «hecho»: todos los productos del DDT o solo los críticos.",
    "Nombrar al responsable del catálogo de Labores Culturales (jornal/mz por labor).",
    "Fijar el % de desvío de costo que dispara una alerta, y que la reunión del sábado se haga con la pantalla.",
  ];
  dec.forEach((t, i) => {
    const y = 3.55 + i * 0.68;
    s.addShape(pres.shapes.OVAL, { x: 0.8, y, w: 0.5, h: 0.5, fill: { color: H.accent1 }, line: { color: H.accent1 }, objectName: "Decision " + (i + 1) });
    txt(s, String(i + 1), { x: 0.8, y, w: 0.5, h: 0.5, fontSize: 16, bold: true, color: C.text2, align: "center", valign: "middle" });
    txt(s, t, { x: 1.5, y, w: 11.0, h: 0.5, fontSize: 18, color: C.background1, valign: "middle" });
  });
  s.addNotes("Pedimos cinco decisiones: aprobar el planificador y sus fases; de dónde sale el precio del plan y la tarifa de jornal; qué cuenta como hecho; quién mantiene el catálogo de Labores Culturales; y el porcentaje de desvío que dispara una alerta, junto con el compromiso de hacer la reunión del sábado con la pantalla. Con eso arrancamos la fase 1.");

  await pres.writeFile({ fileName: OUT });
  // pptxgenjs escribe los huecos (null) de una serie como <c:v></c:v>: PowerPoint no abre el archivo. Se quitan esos puntos.
  const JSZip = require("jszip");
  const fs = require("fs");
  const zip = await JSZip.loadAsync(fs.readFileSync(OUT));
  for (const f of Object.keys(zip.files).filter((k) => /^ppt\/charts\/chart\d+\.xml$/.test(k))) {
    const xml = await zip.file(f).async("string");
    zip.file(f, xml.replace(/<c:pt idx="\d+"><c:v><\/c:v><\/c:pt>/g, ""));
  }
  fs.writeFileSync(OUT, await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }));
  await applyTheme(OUT, THEME);
  console.log("OK " + OUT);
})().catch((e) => { console.error(e); process.exit(1); });
