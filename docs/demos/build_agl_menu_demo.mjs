// Genera docs/demos/agl-menu-propuestas.html: demo AUTOCONTENIDA (un solo archivo) de propuestas para el menú de AGL.
// Es 100 % fiel porque INCRUSTA lo real: el CSS de la plataforma (tema, styles, components, scripts), el Tailwind local, los íconos
// del menú (ui/iconosMenu.js), el logo y la estructura del sidebar de index.html, y el menu_schema.json real de PRODUCCIÓN.
// Uso: node docs/demos/build_agl_menu_demo.mjs   (no toca AGL; solo lee)
import fs from "node:fs";
import path from "node:path";

const AGL = "C:/HENRYALVARADO2022/AGLGestion_App/frontend";
const MENU = "C:/Users/Hhernandez/OneDrive - Agropecuaria Montelibano/Escritorio/TORRE DE CONTROL/Torre Control dv/data/sistema/menu_schema.json";
const SALIDA = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\//, "")), "agl-menu-propuestas.html");
const leer = (p) => fs.readFileSync(p, "utf8");
const css = ["tema", "styles", "components", "scripts"].map((n) => leer(`${AGL}/css/${n}.css`)).join("\n");
const tailwind = leer(`${AGL}/js/vendor/tailwind.min.js`).replaceAll("</script", "<\\/script");
const index = leer(`${AGL}/index.html`);
const logo = index.slice(index.indexOf('<svg class="logo-torre"'), index.indexOf("</svg>", index.indexOf('<svg class="logo-torre"')) + 6);
const iconos = leer(`${AGL}/js/ui/iconosMenu.js`);
const trazos = iconos.slice(iconos.indexOf("const TRAZOS = {") + 15, iconos.indexOf("\n};", iconos.indexOf("const TRAZOS = {")) + 2);
const porTcode = iconos.slice(iconos.indexOf("export const ICONO_POR_TCODE = {") + 31, iconos.indexOf("\n};", iconos.indexOf("export const ICONO_POR_TCODE")) + 2);
const esquema = JSON.parse(leer(MENU).replace(/^\uFEFF/, ""));

const html = String.raw`<!doctype html>
<html lang="es" data-theme="light">
<head>
<meta charset="utf-8"><title>AGL · Propuestas de menú (demo)</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800;900&display=swap" rel="stylesheet">
<script>${tailwind}</script>
<script>tailwind.config={theme:{extend:{colors:{agricola:{DEFAULT:"#165C27",dark:"#114A1F"},vibrante:"#8CC63F",marino:"#1A2530",naranja:{DEFAULT:"#F37021",dark:"#D95F15"},turquesa:"#00A99D",sol:"#FFD100",fondo:"#F4F6F8"},fontFamily:{sans:["var(--fuente-app)"]}}}};</script>
<style>
${css}
/* ===== Solo de la demo (usa las variables reales de la plataforma) ===== */
html,body{height:100%;margin:0}
body{display:flex;flex-direction:column;background:var(--c-fondo,#F4F6F8);font-family:var(--fuente-app)}
.dm-barra{flex:none;display:flex;flex-wrap:wrap;align-items:center;gap:10px 16px;padding:10px 16px;background:var(--c-superficie);border-bottom:1px solid var(--c-borde);color:var(--c-texto)}
.dm-barra h1{margin:0;font-size:.95rem;font-weight:700}
.dm-tabs{display:flex;gap:6px}
.dm-tab{padding:7px 14px;border:1px solid var(--c-borde);border-radius:10px;background:var(--c-superficie);color:var(--c-texto-2);font:600 .84rem var(--fuente-app);cursor:pointer}
.dm-tab[aria-selected=true]{background:var(--c-verde-suave);border-color:var(--c-acento-texto,var(--verde-agricola));color:var(--c-acento-texto,var(--verde-agricola))}
.dm-ctl{display:flex;align-items:center;gap:6px;font-size:.8rem;color:var(--c-texto-2)}
.dm-ctl select,.dm-ctl button{padding:5px 8px;border:1px solid var(--c-borde);border-radius:8px;background:var(--c-superficie);color:var(--c-texto);font:500 .8rem var(--fuente-app)}
.dm-estado{margin-left:auto;padding:5px 12px;border-radius:999px;font-size:.8rem;font-weight:700}
.dm-estado.ok{background:var(--c-verde-suave);color:var(--c-acento-texto,var(--verde-agricola))}
.dm-estado.mal{background:var(--c-rojo-suave,#fee2e2);color:var(--c-rojo-texto,#b91c1c)}
.dm-nota{flex:none;padding:8px 16px;background:var(--c-superficie-2);border-bottom:1px solid var(--c-borde);color:var(--c-texto-2);font-size:.84rem;line-height:1.4}
.dm-nota b{color:var(--c-texto)}
.dm-marco{flex:1;min-height:0;overflow:auto;padding:14px;background:var(--c-superficie-3,#e9edf1)}
.dm-marco .layout{height:var(--alto-demo,calc(100vh - 150px));border:1px solid var(--c-borde);border-radius:12px;overflow:hidden;position:relative;background:var(--c-fondo,#F4F6F8)}
.dm-marco .layout.sidebar-colapsado{grid-template-columns:var(--ancho-sidebar-colapsado) minmax(0,1fr)}
.dm-marco .layout{grid-template-rows:var(--alto-topbar) minmax(0,1fr) 28px}
.dm-estadobar{grid-area:estado;display:flex;align-items:center;padding:0 14px;background:var(--c-superficie);border-top:1px solid var(--c-borde);font-size:.72rem;color:var(--c-texto-3)}
.dm-contenido{grid-area:contenido;position:relative;overflow:auto;padding:18px;color:var(--c-texto)}
.dm-contenido h2{margin:0 0 4px;font-size:1.15rem}.dm-contenido p{margin:0 0 14px;color:var(--c-texto-3);font-size:.86rem}
/* Opción 1 */
.dm-sub{display:flex;align-items:center;gap:6px;width:100%;margin:10px 0 2px;padding:2px 6px;border:0;background:transparent;font:600 .68rem var(--fuente-app);letter-spacing:.08em;text-transform:uppercase;color:var(--c-texto-4);cursor:pointer;text-align:left}
.dm-sub .chevron{width:12px;height:12px;margin-left:auto}
.dm-sub[aria-expanded=false] .chevron{transform:rotate(-90deg)}
.dm-sub:hover{color:var(--c-texto-2)}
.dm-compacto a.menu-item,.dm-compacto button.menu-item{padding:6px 10px}
.dm-compacto a.menu-subitem{padding:5px 8px}
.dm-compacto .menu{gap:0;padding:10px 12px}
.dm-vacio{margin:10px 12px;font-size:.82rem;color:var(--c-texto-3)}
mark.dm-m{background:rgba(140,198,63,.35);color:inherit;border-radius:3px;padding:0 1px}
/* Opción 2: panel del módulo junto a la barra de íconos */
.dm-panel{position:absolute;left:var(--ancho-sidebar-colapsado);top:0;bottom:28px;z-index:30;width:300px;display:flex;flex-direction:column;background:var(--c-superficie);border-right:1px solid var(--c-borde);box-shadow:18px 0 36px -18px rgba(15,23,42,.35)}
.dm-panel-cab{display:flex;align-items:center;gap:8px;height:var(--alto-topbar);padding:0 14px;border-bottom:1px solid var(--c-borde);font-weight:700;color:var(--c-texto)}
.dm-panel-cab .icono{color:var(--verde-agricola)}
.dm-panel-cab button{margin-left:auto;padding:4px 8px;border:1px solid var(--c-borde);border-radius:8px;background:var(--c-superficie);color:var(--c-texto-2);font:600 .72rem var(--fuente-app);cursor:pointer}
.dm-panel-cuerpo{flex:1;overflow:auto;padding:8px 12px 16px}
.dm-panel-cuerpo .menu-seccion{margin:14px 6px 4px}
.dm-fijo .dm-panel{position:relative;left:auto}
/* Barra de íconos con etiqueta corta bajo cada ícono (la clase real «sidebar-colapsado» oculta los textos: aquí se muestran pequeños) */
.layout.dm-rail{--ancho-sidebar-colapsado:84px}
.layout.dm-rail .menu .menu-item{flex-direction:column;justify-content:center;gap:3px;padding:8px 2px;text-align:center}
.layout.dm-rail .menu .menu-texto{display:block;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:.64rem;line-height:1.1;font-weight:600}
.layout.dm-rail .menu button.menu-modulo{padding:5px 2px}
.layout.dm-rail .menu .menu-item{padding:5px 2px}
.layout.dm-rail .menu{padding:8px 10px;gap:1px}
.layout.dm-rail .menu button.menu-modulo .icono{width:24px;height:24px;color:var(--c-texto-3)}
.layout.dm-rail .menu button.menu-modulo.abierto .icono{color:var(--verde-agricola)}
.layout.dm-rail .menu button.menu-modulo.abierto{background:var(--c-verde-suave);color:var(--verde-agricola)}
.layout.dm-rail .dm-panel .menu-item{flex-direction:row;justify-content:flex-start;gap:12px;padding:8px 10px;text-align:left}
.layout.dm-rail .dm-panel .menu-texto{display:inline;max-width:none;overflow:visible;white-space:normal;font-size:.84rem;font-weight:500;line-height:1.25}
.layout.dm-rail .dm-panel .icono{width:20px;height:20px}
.layout.dm-rail .dm-panel .menu-item.activo .menu-texto{font-weight:600}
.dm-panel.dm-ancho{width:600px}
.dm-panel.dm-ancho .dm-panel-cuerpo{column-count:2;column-gap:18px}
.dm-sec{break-inside:avoid;margin-bottom:4px}
.dm-sec .menu-seccion{margin-top:12px}
.layout.dm-rail .dm-panel .menu-seccion{display:block;white-space:nowrap}
.layout.dm-rail.dm-fijo .dm-panel{box-shadow:none}
/* Opción 3: favoritos, recientes y «Todos los módulos» */
.dm-estrella{margin-left:auto;padding:2px;border:0;background:transparent;color:var(--c-texto-4);cursor:pointer;opacity:0;line-height:0}
.menu-item:hover .dm-estrella,.dm-estrella.on{opacity:1}
.dm-estrella.on{color:#d99a00}
.dm-estrella svg{width:15px;height:15px;fill:none;stroke:currentColor;stroke-width:1.8}.dm-estrella.on svg{fill:currentColor}
.dm-todos{position:absolute;top:0;right:0;bottom:28px;left:var(--ancho-sidebar);z-index:30;display:flex;flex-direction:column;background:var(--c-fondo,#F4F6F8)}
.dm-todos-cab{display:flex;align-items:center;gap:12px;padding:14px 18px;border-bottom:1px solid var(--c-borde);background:var(--c-superficie)}
.dm-todos-cab h3{margin:0;font-size:1.05rem;color:var(--c-texto)}
.dm-todos-cab button{margin-left:auto}
.dm-cierra{padding:6px 12px;border:1px solid var(--c-borde);border-radius:8px;background:var(--c-superficie);color:var(--c-texto-2);font:600 .8rem var(--fuente-app);cursor:pointer}
.dm-tarjeta-estrella{border:0;background:transparent;color:var(--c-texto-4);cursor:pointer;line-height:0;padding:0}
.dm-tarjeta-estrella.on{color:#d99a00}.dm-tarjeta-estrella svg{width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:1.8}.dm-tarjeta-estrella.on svg{fill:currentColor}
.cat-tarjeta .dm-tc{display:flex;align-items:center;gap:8px}
.cat-tarjeta .icono{color:var(--verde-agricola);width:18px;height:18px}
.dm-tema-n{font-weight:600;color:var(--c-texto-4);text-transform:none;letter-spacing:0}
.sidebar .menu{scrollbar-gutter:stable}
/* Opción 3: accesos rápidos en una fila y «Todos los módulos» siempre visible al pie del menú */
.dm-rapida{display:flex;gap:4px;margin-bottom:2px}
.dm-rapida .dm-rapido{flex:1;justify-content:center;padding:9px 0;gap:0}
.dm-solo-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
.dm-todos-pie{position:sticky;bottom:-16px;margin-top:auto;padding:8px 0 16px;background:var(--c-superficie);border-top:1px solid var(--gris-borde)}
.layout.dm-rail .dm-todos-pie{display:none}
/* Arreglo de un fallo REAL del menú actual: con el menú desbordado, las etiquetas («MÓDULOS») se encogen a alto 0 y desaparecen. Las propuestas lo corrigen. */
.dm-fix .menu > *{flex-shrink:0}
</style>
</head>
<body>
<div class="dm-barra">
  <h1>AGL · Propuestas para el menú <span style="font-weight:500;color:var(--c-texto-3)">(demo, no cambia la plataforma)</span></h1>
  <div class="dm-tabs" role="tablist" aria-label="Propuestas">
    <button class="dm-tab" role="tab" data-op="actual" aria-selected="true">Actual</button>
    <button class="dm-tab" role="tab" data-op="1">1 · Acordeón inteligente</button>
    <button class="dm-tab" role="tab" data-op="2">2 · Barra de íconos + panel</button>
    <button class="dm-tab" role="tab" data-op="3">3 · Favoritos + Todos los módulos</button>
  </div>
  <label class="dm-ctl">Alto de pantalla
    <select id="dm-alto"><option value="">Esta ventana</option><option value="695px" selected>695 px (tu pantalla al 125 %)</option><option value="1010px">1010 px (Full HD al 100 %)</option></select></label>
  <label class="dm-ctl"><input type="checkbox" id="dm-extra"> Con Taller Mecánico (ejemplo de crecimiento)</label>
  <button class="dm-ctl" id="dm-tema" style="padding:5px 10px;border:1px solid var(--c-borde);border-radius:8px;background:var(--c-superficie);color:var(--c-texto);cursor:pointer">Tema claro / oscuro</button>
  <span class="dm-estado" id="dm-estado" role="status"></span>
</div>
<div class="dm-nota" id="dm-nota"></div>
<div class="dm-marco"><div class="layout" id="app">
  <aside class="sidebar" aria-label="Menú principal">
    <div class="flex h-16 shrink-0 items-center border-b border-gray-100 sidebar-marca">
      ${logo}
      <span class="menu-texto sidebar-titulo text-base font-bold text-marino">Torre Control</span>
    </div>
    <div class="sidebar-comando">
      <form id="form-tcode" class="relative" role="search" autocomplete="off">
        <span class="pointer-events-none absolute inset-y-0 left-2.5 flex items-center text-gray-400" aria-hidden="true"><svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 4 3-4 3M12 15h6"/></svg></span>
        <input id="tcode" type="text" placeholder="T-Code: /TR02" spellcheck="false" aria-label="Código de transacción (T-Code)"
          class="w-full rounded-md border border-gray-300 bg-gray-50 py-1.5 pl-7 pr-2 font-mono text-xs uppercase text-marino outline-none transition placeholder:normal-case placeholder:text-gray-400 focus:border-agricola focus:bg-white focus:ring-1 focus:ring-agricola">
      </form>
      <button type="button" id="btn-comando" class="menu-item sidebar-solo-colapsado" title="Código de transacción (T-Code)"><svg class="icono" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 4 3-4 3M12 15h6"/></svg></button>
    </div>
    <nav class="menu" id="menu" aria-label="Navegación"></nav>
    <div class="sidebar-cuenta">
      <button type="button" class="sidebar-perfil" title="Cuenta y configuración">
        <span aria-hidden="true" class="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-agricola text-xs font-bold text-white ring-2 ring-green-100">HA</span>
        <span class="menu-texto usuario-datos flex min-w-0 flex-1 flex-col text-left leading-tight"><strong class="truncate text-sm font-semibold text-marino">Henry Alvarado</strong><span class="truncate text-xs text-gray-500">Administrador</span></span>
      </button>
    </div>
    <button type="button" class="sidebar-toggle" id="btn-colapsar" aria-label="Contraer menú" title="Contraer menú"><svg class="icono" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg></button>
  </aside>
  <header class="topbar flex items-center justify-between gap-4 border-b border-gray-200 bg-white px-6">
    <nav class="migas flex min-w-0 items-center gap-2 text-sm text-gray-500" id="migas" aria-label="Ruta"></nav>
    <div class="flex shrink-0 items-center gap-3"><span class="text-xs font-semibold uppercase tracking-wider text-gray-500">Temporada</span><span class="rounded-md border border-gray-300 px-3 py-1.5 text-sm text-marino">Temporada 2026-2027</span></div>
  </header>
  <main class="dm-contenido" id="contenido"></main>
  <div class="dm-estadobar" id="estadobar">AGL · Henry Alvarado</div>
</div></div>
<script>
const SCHEMA = ${JSON.stringify(esquema)};
const R = 'fill="currentColor" stroke="none"';
const TRAZOS = ${trazos};
const ICONO_POR_TCODE = ${porTcode};
TRAZOS.todos = '<rect x="3.5" y="3.5" width="7" height="7" rx="1.6"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.6"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.6"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.6"/>';
TRAZOS.reloj = '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>';
const TALLER = {tipo:"carpeta",id:"taller",titulo:"Taller Mecánico",icono:"llave",hijos:[
  {tipo:"enlace",id:"tl02",titulo:"Pedidos de Repuestos",tcode:"/TL02",icono:"portapapeles"},
  {tipo:"enlace",id:"tl03",titulo:"Almacén · SOLPED",tcode:"/TL03",icono:"almacen"},
  {tipo:"enlace",id:"tl04",titulo:"Flota y Catálogos",tcode:"/TL04",icono:"tractor"},
  {tipo:"seccion",titulo:"Próximamente (ejemplo)"},
  {tipo:"enlace",id:"tl05",titulo:"Reparaciones en curso",tcode:"/TL05",icono:"llave"},
  {tipo:"enlace",id:"tl06",titulo:"Mantenimientos próximos",tcode:"/TL06",icono:"calendario"},
  {tipo:"enlace",id:"tl07",titulo:"Presupuesto y gastos",tcode:"/TL07",icono:"calculo"},
  {tipo:"enlace",id:"tl08",titulo:"Plan de trabajo diario",tcode:"/TL08",icono:"portapapeles"}]};
const $ = (s, r = document) => r.querySelector(s);
const NS = "http://www.w3.org/2000/svg";
const iconoDe = (nodo) => { const t = String(nodo.tcode || "").toUpperCase(); return (nodo.icono && nodo.icono !== "enlace" && TRAZOS[nodo.icono]) ? nodo.icono : (ICONO_POR_TCODE[t] || nodo.icono); };
function svg(nombre, clase = "icono", generico = "enlace") { const s = document.createElementNS(NS, "svg"); s.setAttribute("class", clase); s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("aria-hidden", "true"); s.innerHTML = TRAZOS[nombre] || TRAZOS[generico]; return s; }
function el(tag, props = {}, ...hijos) { const e = document.createElement(tag); for (const [k, v] of Object.entries(props)) { if (v === null || v === undefined || v === false) continue; if (k === "className") e.className = v; else if (k.startsWith("on")) e.addEventListener(k.slice(2).toLowerCase(), v); else e.setAttribute(k, v === true ? "" : v); } hijos.flat().forEach((h) => { if (h !== null && h !== undefined) e.append(h.nodeType ? h : document.createTextNode(h)); }); return e; }

let nodos = []; let op = "actual"; let activo = "inicio"; let ruta = ["Inicio"];
const favoritos = new Set(["gestor-ordenes", "turnos-de-riego", "ltp-insumos", "trasplante"]);
const recientes = ["gestor-ordenes", "plan-nutricional"];
let abiertas = new Set();       // carpetas abiertas (Actual y Opción 1)
const subEstado = new Map();    // subtítulos plegados/abiertos a mano (Opción 1); sin dato = abierto solo si contiene la pantalla actual
let panelAbierto = null; let panelFijo = false;   // Opción 2
let filtro = ""; let compacto = false;

function nodosActuales() { return [...SCHEMA.nodos.filter((n) => n.id !== "nueva-carpeta" || true), ...($("#dm-extra").checked ? [TALLER] : [])]; }
function todosLosEnlaces(lista = nodos, camino = [], seccion = "") { return lista.flatMap((n) => { if (n.tipo === "seccion") { seccion = n.titulo; return []; } if (n.tipo === "enlace") return [{ ...n, camino, seccion }]; if (n.tipo === "carpeta") { const r = todosLosEnlaces(n.hijos, [...camino, n.titulo], ""); return r; } return []; }); }
const porId = (id) => todosLosEnlaces().find((n) => n.id === id) || (nodos.find((n) => n.id === id));
function ir(nodo) { activo = nodo.id; ruta = [...(nodo.camino || []), nodo.titulo]; const i = recientes.indexOf(nodo.id); if (i >= 0) recientes.splice(i, 1); if (nodo.id !== "inicio") recientes.unshift(nodo.id); recientes.length = Math.min(recientes.length, 4); pintar(); }

function enlace(nodo, { sub = false, estrella = false, marca = "" } = {}) {
  const a = el("a", { href: "#", className: "menu-item" + (sub ? " menu-subitem" : "") + (activo === nodo.id ? " activo" : ""), "data-nodo": nodo.id, title: nodo.tcode ? nodo.titulo + " (" + nodo.tcode + ")" : nodo.titulo,
    "aria-current": activo === nodo.id ? "page" : null, onclick: (e) => { e.preventDefault(); ir(nodo); } },
    svg(iconoDe(nodo)), el("span", { className: "menu-texto" }, marca ? resaltar(nodo.titulo) : nodo.titulo));
  if (estrella) a.append(botonEstrella(nodo));
  return a;
}
function resaltar(texto) { if (!filtro) return texto; const i = texto.toLowerCase().indexOf(filtro.toLowerCase()); if (i < 0) return texto; const f = document.createDocumentFragment(); f.append(texto.slice(0, i), el("mark", { className: "dm-m" }, texto.slice(i, i + filtro.length)), texto.slice(i + filtro.length)); return f; }
function botonEstrella(nodo, clase = "dm-estrella") {
  const on = favoritos.has(nodo.id);
  const b = el("button", { type: "button", className: clase + (on ? " on" : ""), title: on ? "Quitar de favoritos" : "Fijar en favoritos", "aria-pressed": String(on),
    onclick: (e) => { e.preventDefault(); e.stopPropagation(); on ? favoritos.delete(nodo.id) : favoritos.add(nodo.id); pintar(); } });
  const s = document.createElementNS(NS, "svg"); s.setAttribute("viewBox", "0 0 24 24"); s.innerHTML = '<path d="m12 3.5 2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.8 6.8 19.6l1-5.8-4.3-4.1 5.9-.8z"/>'; b.append(s); return b;
}
const coincide = (n) => !filtro || (n.titulo + " " + (n.tcode || "")).toLowerCase().includes(filtro.toLowerCase());
const chev = (clase = "chevron menu-texto") => svg("chevron", clase);

/* ---------- ACTUAL: igual que la plataforma (varias carpetas abiertas a la vez) ---------- */
function pintarActual(m) {
  const construir = (lista, prof) => lista.flatMap((n) => {
    if (n.tipo === "seccion") return [el("p", { className: "menu-texto menu-seccion" }, n.titulo)];
    if (n.tipo === "enlace") { const a = enlace(n, { sub: prof > 0 }); return [prof ? el("li", {}, a) : a]; }
    const id = "s-" + n.id; const abierta = abiertas.has(n.id);
    return [el("div", { className: "menu-grupo" },
      el("button", { type: "button", className: "menu-item menu-modulo" + (abierta ? " abierto" : ""), "aria-expanded": String(abierta), title: n.titulo, onclick: () => { abierta ? abiertas.delete(n.id) : abiertas.add(n.id); pintar(); } },
        svg(n.icono, "icono", "carpeta"), el("span", { className: "menu-texto" }, n.titulo), chev()),
      el("ul", { id, className: "submenu", hidden: !abierta }, ...construir(n.hijos, prof + 1)))];
  });
  m.replaceChildren(...construir(nodos, 0));
}

/* ---------- OPCIÓN 1: acordeón inteligente ---------- */
function pintarOp1(m) {
  const lista = [];
  const hayFiltro = Boolean(filtro);
  const grupo = (n) => {
    const hijosFiltrados = []; let seccionActual = null; const secciones = [];
    n.hijos.forEach((h) => { if (h.tipo === "seccion") { seccionActual = { titulo: h.titulo, items: [] }; secciones.push(seccionActual); } else { if (!seccionActual) { seccionActual = { titulo: null, items: [] }; secciones.push(seccionActual); } if (coincide(h)) seccionActual.items.push(h); } });
    const total = secciones.reduce((a, s) => a + s.items.length, 0);
    if (hayFiltro && !total) return null;
    const abierta = hayFiltro ? true : abiertas.has(n.id);
    const cuerpo = secciones.filter((s) => s.items.length).flatMap((s) => {
      const clave = n.id + "|" + s.titulo; const conActivo = s.items.some((i) => i.id === activo);
      const plegada = !hayFiltro && s.titulo && (subEstado.has(clave) ? !subEstado.get(clave) : !conActivo);   // por defecto solo se ve el subtítulo de la pantalla actual
      const cab = s.titulo ? [el("button", { type: "button", className: "dm-sub", "aria-expanded": String(!plegada), onclick: () => { subEstado.set(clave, plegada); pintar(); } }, s.titulo, el("span", { className: "dm-tema-n" }, "· " + s.items.length), chev("chevron")) ] : [];
      return [...cab, ...(plegada ? [] : s.items.map((h) => el("li", {}, enlace(h, { sub: true, marca: hayFiltro }))))];
    });
    return el("div", { className: "menu-grupo" },
      el("button", { type: "button", className: "menu-item menu-modulo" + (abierta ? " abierto" : ""), "aria-expanded": String(abierta), title: n.titulo,
        onclick: () => { const ya = abiertas.has(n.id); abiertas = new Set(ya ? [] : [n.id]); pintar(); } },
        svg(n.icono, "icono", "carpeta"), el("span", { className: "menu-texto" }, n.titulo), chev()),
      el("ul", { className: "submenu", hidden: !abierta }, ...cuerpo));
  };
  nodos.forEach((n) => {
    if (n.tipo === "seccion") { if (!hayFiltro) lista.push(el("p", { className: "menu-texto menu-seccion" }, n.titulo)); }
    else if (n.tipo === "enlace") { if (coincide(n)) lista.push(enlace(n, { marca: hayFiltro })); }
    else { const g = grupo(n); if (g) lista.push(g); }
  });
  if (hayFiltro && !lista.length) lista.push(el("p", { className: "dm-vacio" }, "Nada coincide con «" + filtro + "»."));
  m.replaceChildren(...lista);
}

/* ---------- OPCIÓN 2: barra de íconos + panel del módulo ---------- */
function pintarOp2(m) {
  const items = [];
  nodos.forEach((n) => {
    if (n.tipo === "seccion") { items.push(el("div", { className: "menu-grupo", style: "margin-top:6px;padding-top:6px;border-top:1px solid var(--gris-borde)" })); return; }
    if (n.tipo === "enlace") { items.push(enlace(n)); return; }
    items.push(el("button", { type: "button", className: "menu-item menu-modulo" + (panelAbierto === n.id ? " abierto activo" : ""), "aria-expanded": String(panelAbierto === n.id), title: n.titulo,
      onclick: () => { panelAbierto = panelAbierto === n.id ? null : n.id; pintar(); } }, svg(n.icono, "icono", "carpeta"), el("span", { className: "menu-texto" }, n.titulo)));
  });
  m.replaceChildren(...items);
  const previo = $("#dm-panel"); if (previo) previo.remove();
  const carpeta = nodos.find((n) => n.id === panelAbierto);
  if (carpeta) {
    const secs = []; let actual = null;
    carpeta.hijos.forEach((h) => { if (h.tipo === "seccion") { actual = { titulo: h.titulo, items: [] }; secs.push(actual); } else { if (!actual) { actual = { titulo: null, items: [] }; secs.push(actual); } actual.items.push(h); } });
    const cuerpo = secs.map((s) => el("div", { className: "dm-sec" }, s.titulo ? el("p", { className: "menu-seccion" }, s.titulo) : null, ...s.items.map((h) => enlace(h, { sub: true }))));
    const ancho = carpeta.hijos.filter((h) => h.tipo === "enlace").length > 8;   // módulo grande: panel de dos columnas (crece a lo ancho, no a lo alto)
    const panel = el("div", { id: "dm-panel", className: "dm-panel" + (ancho ? " dm-ancho" : ""), role: "region", "aria-label": carpeta.titulo },
      el("div", { className: "dm-panel-cab" }, svg(carpeta.icono, "icono", "carpeta"), carpeta.titulo,
        el("button", { type: "button", title: "Fijar el panel (queda abierto al elegir)", onclick: () => { panelFijo = !panelFijo; pintar(); } }, panelFijo ? "Fijado ✓" : "Fijar"),
        el("button", { type: "button", "aria-label": "Cerrar panel", style: "margin-left:4px", onclick: () => { panelAbierto = null; pintar(); } }, "×")),
      el("div", { className: "dm-panel-cuerpo" }, ...cuerpo));
    $("#app").append(panel);
  }
}

/* ---------- OPCIÓN 3: favoritos + recientes + «Todos los módulos» ---------- */
let todosAbierto = false;
function pintarOp3(m) {
  const enl = todosLosEnlaces();
  const sinCarpeta = nodos.filter((n) => n.tipo === "enlace" && ["inicio", "cerebro", "mi-dia", "manual"].includes(n.id));
  const favs = enl.filter((n) => favoritos.has(n.id));
  const recs = recientes.map((id) => enl.find((n) => n.id === id)).filter((n) => n && !favoritos.has(n.id));
  const bloque = (titulo, lista, vacio) => [el("p", { className: "menu-texto menu-seccion" }, titulo), ...(lista.length ? lista.map((n) => enlace(n, { estrella: true })) : [el("p", { className: "dm-vacio menu-texto" }, vacio)])];
  const rapida = el("div", { className: "dm-rapida", role: "group", "aria-label": "Accesos rápidos" }, ...sinCarpeta.map((n) => {
    const a = enlace(n); a.querySelector(".menu-texto").className = "dm-solo-sr"; a.classList.add("dm-rapido"); return a; }));
  m.replaceChildren(
    rapida,
    ...bloque("Favoritos", favs, "Fija con ★ lo que más usas."),
    ...(recs.length ? bloque("Recientes", recs.slice(0, 3), "") : []),
    el("div", { className: "dm-todos-pie" },
      el("button", { type: "button", className: "menu-item menu-modulo" + (todosAbierto ? " abierto" : ""), title: "Ver todos los módulos y transacciones (Ctrl+M)", onclick: () => { todosAbierto = true; pintar(); } },
        svg("todos"), el("span", { className: "menu-texto" }, "Todos los módulos"))));
  const previo = $("#dm-todos"); if (previo) previo.remove();
  if (todosAbierto) {
    const buscar = el("input", { type: "search", className: "cat-buscar", placeholder: "Buscar módulo, T-Code…", "aria-label": "Buscar módulo", value: filtro, oninput: (e) => { filtro = e.target.value; pintarTodos(); } });
    const cont = el("div", { className: "cat-inicio", id: "dm-todos-cont" });
    const panel = el("div", { id: "dm-todos", className: "dm-todos", role: "dialog", "aria-label": "Todos los módulos" },
      el("div", { className: "dm-todos-cab" }, svg("todos", "icono"), el("h3", {}, "Todos los módulos"), buscar, el("button", { type: "button", className: "dm-cierra", style: "margin-left:auto", onclick: () => { todosAbierto = false; filtro = ""; pintar(); } }, "Cerrar (Esc)")), cont);
    $("#app").append(panel); pintarTodos(); setTimeout(() => buscar.focus(), 0);
  }
}
function pintarTodos() {
  const cont = $("#dm-todos-cont"); if (!cont) return;
  const secciones = [];
  const directos = nodos.filter((n) => n.tipo === "enlace");
  const agrupa = (titulo, lista) => { const f = lista.filter(coincide); if (f.length) secciones.push({ titulo, lista: f }); };
  agrupa("Generales", directos.filter((n) => ["inicio", "cerebro", "mi-dia", "manual", "inventario"].includes(n.id)));
  agrupa("Planificación", directos.filter((n) => n.id === "pl01"));
  nodos.filter((n) => n.tipo === "carpeta").forEach((c) => { let sec = c.titulo; let acc = []; const vaciar = () => { agrupa(sec, acc); acc = []; }; c.hijos.forEach((h) => { if (h.tipo === "seccion") { vaciar(); sec = c.titulo + " · " + h.titulo; } else acc.push(h); }); vaciar(); });
  const frag = secciones.map((s) => el("section", { className: "cat-tema" },
    el("h4", { className: "cat-tema-titulo" }, s.titulo, el("span", { className: "cat-tema-n" }, String(s.lista.length))),
    el("div", { className: "cat-tarjetas" }, ...s.lista.map((n) => el("a", { href: "#", className: "cat-tarjeta", onclick: (e) => { e.preventDefault(); todosAbierto = false; filtro = ""; ir(n); } },
      el("span", { className: "cat-tarjeta-cab" }, el("span", { className: "dm-tc" }, svg(iconoDe(n)), el("span", { className: "cat-tarjeta-titulo" }, n.titulo)), el("span", { className: "dm-tc" }, n.tcode ? el("span", { className: "cat-tcode" }, n.tcode) : null, botonEstrella(n, "dm-tarjeta-estrella"))))))));
  cont.replaceChildren(...(frag.length ? frag : [el("p", { className: "cat-vacio" }, "Ningún módulo coincide con la búsqueda.")]));
}

/* ---------- Marco común ---------- */
const NOTAS = {
  actual: "<b>Así está hoy.</b> Cada carpeta se abre y se queda abierta; con Torre Control abierta la lista ya pasa del alto de la pantalla. Con el menú contraído, todos los ítems se vuelven una columna larga de íconos.",
  1: "<b>Cambia poco, ayuda ya.</b> Solo una carpeta abierta a la vez · dentro de la carpeta solo se ve abierto el subtítulo de la pantalla actual (Riego, Trasplante… se despliegan con un clic) · el campo de arriba filtra el menú al escribir (con «/» sigue siendo T-Code) · opción «Compacto». Corrige también el fallo de que «MÓDULOS» desaparece al desbordar. <b>Límite:</b> un subtítulo muy grande aún puede necesitar scroll.",
  2: "<b>El menú nunca crece hacia abajo.</b> La barra de íconos solo lista módulos; al pulsar uno se abre su panel (alto completo) junto a la barra. Un módulo grande abre su panel en dos columnas (crece a lo ancho, no a lo alto). «Fijar» lo deja abierto. <b>Costo:</b> un clic más para llegar a una opción, y la barra mide 84 px (hoy 268 px): el contenido gana espacio, salvo con el panel fijo (+300 px, o +600 px en dos columnas).",
  3: "<b>Tú armas el menú corto.</b> Arriba quedan tus Favoritos (★) y Recientes; todo lo demás está en «Todos los módulos», un panel con tarjetas por tema y buscador (igual al inicio de Base de datos). El menú casi no crece aunque se agreguen 100 pantallas. <b>Costo:</b> cada persona debe elegir sus favoritos la primera vez."
};
function pintar() {
  nodos = nodosActuales();
  const layout = $("#app");
  layout.classList.toggle("sidebar-colapsado", op === "2");
  layout.classList.toggle("dm-fix", op !== "actual");
  layout.classList.toggle("dm-rail", op === "2");
  layout.classList.toggle("dm-fijo", op === "2" && panelFijo);
  layout.classList.toggle("dm-compacto", op === "1" && compacto);
  $("#menu").parentElement.classList.toggle("dm-compacto", op === "1" && compacto);
  $("#tcode").placeholder = op === "1" ? "T-Code o buscar…" : "T-Code: /TR02";
  $("#btn-colapsar").style.display = op === "2" ? "none" : "";
  const m = $("#menu");
  ({ actual: pintarActual, 1: pintarOp1, 2: pintarOp2, 3: pintarOp3 })[op](m);
  if (op !== "2") { const p = $("#dm-panel"); if (p) p.remove(); }
  if (op !== "3") { const p = $("#dm-todos"); if (p) p.remove(); }
  $("#migas").replaceChildren(...ruta.flatMap((t, i) => [i ? el("span", { className: "text-gray-300" }, "/") : null, el("span", { className: i === ruta.length - 1 ? "font-medium text-marino" : "" }, t)]).filter(Boolean));
  $("#contenido").replaceChildren(el("h2", {}, ruta.at(-1)), el("p", {}, "Pantalla de ejemplo: aquí va el contenido del módulo."),
    el("div", { className: "cat-tarjetas" }, ...["Resumen", "Pendientes", "Avisos"].map((t) => el("div", { className: "cat-tarjeta" }, el("span", { className: "cat-tarjeta-titulo" }, t), el("span", { className: "cat-tarjeta-desc" }, "Contenido de ejemplo para ver cuánto espacio queda.")))));
  $("#dm-nota").innerHTML = NOTAS[op];
  requestAnimationFrame(() => { const exceso = Math.max(0, m.scrollHeight - m.clientHeight); const e = $("#dm-estado"); const p = $("#dm-panel"); const ep = p ? Math.max(0, p.querySelector(".dm-panel-cuerpo").scrollHeight - p.querySelector(".dm-panel-cuerpo").clientHeight) : 0;
    const total = exceso + ep; e.className = "dm-estado " + (total ? "mal" : "ok");
    e.textContent = total ? "Con scroll: " + (exceso ? "menú +" + exceso + " px" : "") + (ep ? (exceso ? " · " : "") + "panel +" + ep + " px" : "") : "Sin scroll ✔"; });
}
document.querySelectorAll(".dm-tab").forEach((b) => b.addEventListener("click", () => { op = b.dataset.op; filtro = ""; $("#tcode").value = ""; panelAbierto = null; todosAbierto = false; abiertas = new Set(op === "actual" ? ["torre-control"] : (op === "1" ? ["torre-control"] : [])); document.querySelectorAll(".dm-tab").forEach((x) => x.setAttribute("aria-selected", String(x === b))); pintar(); }));
$("#dm-alto").addEventListener("change", (e) => { $("#app").style.setProperty("--alto-demo", e.target.value || ""); if (!e.target.value) $("#app").style.removeProperty("--alto-demo"); pintar(); });
$("#dm-extra").addEventListener("change", pintar);
$("#dm-tema").addEventListener("click", () => { const d = document.documentElement; d.dataset.theme = d.dataset.theme === "dark" ? "light" : "dark"; pintar(); });
$("#form-tcode").addEventListener("submit", (e) => { e.preventDefault(); const q = $("#tcode").value.trim().toLowerCase(); const t = todosLosEnlaces().find((n) => (n.tcode || "").toLowerCase() === q); if (t) { ir(t); $("#tcode").value = ""; filtro = ""; pintar(); } });
$("#tcode").addEventListener("input", (e) => { if (op !== "1") return; const v = e.target.value.trim(); filtro = v.startsWith("/") ? "" : v; pintar(); });
$("#tcode").addEventListener("keydown", (e) => { if (e.key === "Escape") { e.target.value = ""; filtro = ""; pintar(); } });
$("#btn-colapsar").addEventListener("click", () => {});
document.addEventListener("keydown", (e) => { if (e.key === "Escape") { if (todosAbierto) { todosAbierto = false; filtro = ""; pintar(); } else if (panelAbierto && !panelFijo) { panelAbierto = null; pintar(); } }
  if (op === "3" && e.ctrlKey && e.key.toLowerCase() === "m") { e.preventDefault(); todosAbierto = true; pintar(); } });
document.addEventListener("mousedown", (e) => { if (op === "2" && panelAbierto && !panelFijo && !e.target.closest("#dm-panel, .sidebar")) { panelAbierto = null; pintar(); } });
const compactoCtl = el("label", { className: "dm-ctl" }, el("input", { type: "checkbox", onchange: (e) => { compacto = e.target.checked; pintar(); } }), "Compacto (solo Opción 1)"); $(".dm-barra").insertBefore(compactoCtl, $("#dm-estado"));
abiertas = new Set(["torre-control"]); pintar();
</script>
</body></html>`;
fs.writeFileSync(SALIDA, html, "utf8");
console.log("OK", SALIDA, Math.round(html.length / 1024) + " KB");
