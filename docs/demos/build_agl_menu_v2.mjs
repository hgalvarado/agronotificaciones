// Genera docs/demos/agl-menu-v2.html: la propuesta 1 MEJORADA del menú de AGL (secciones con conectores y resalte, barra de íconos
// con panel como la opción 2, botón de colapsar rediseñado). Autocontenida: incrusta el CSS/Tailwind/íconos/logo/menu REALES.
// Uso: node docs/demos/build_agl_menu_v2.mjs   (solo lee AGL; no lo modifica)
import fs from "node:fs";
import path from "node:path";

const AGL = "C:/HENRYALVARADO2022/AGLGestion_App/frontend";
const MENU = "C:/Users/Hhernandez/OneDrive - Agropecuaria Montelibano/Escritorio/TORRE DE CONTROL/Torre Control dv/data/sistema/menu_schema.json";
const SALIDA = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\//, "")), "agl-menu-v2.html");
const leer = (p) => fs.readFileSync(p, "utf8");
const css = ["tema", "styles", "components", "scripts"].map((n) => leer(`${AGL}/css/${n}.css`)).join("\n");
const tailwind = leer(`${AGL}/js/vendor/tailwind.min.js`).replaceAll("</script", "<\\/script");
const index = leer(`${AGL}/index.html`);
const ini = index.indexOf('<svg class="logo-torre"');
const logo = index.slice(ini, index.indexOf("</svg>", ini) + 6);
const iconos = leer(`${AGL}/js/ui/iconosMenu.js`);
const a = iconos.indexOf("const TRAZOS = {");
const trazos = iconos.slice(a + 15, iconos.indexOf("\n};", a) + 2);
const b = iconos.indexOf("export const ICONO_POR_TCODE = {");
const porTcode = iconos.slice(b + 31, iconos.indexOf("\n};", b) + 2);
const esquema = JSON.parse(leer(MENU).replace(/^\uFEFF/, ""));

const html = String.raw`<!doctype html>
<html lang="es" data-theme="light">
<head>
<meta charset="utf-8"><title>AGL · Menú, propuesta 1 mejorada (demo)</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800;900&display=swap" rel="stylesheet">
<script>${tailwind}</script>
<script>tailwind.config={theme:{extend:{colors:{agricola:{DEFAULT:"#165C27",dark:"#114A1F"},vibrante:"#8CC63F",marino:"#1A2530",naranja:{DEFAULT:"#F37021",dark:"#D95F15"},turquesa:"#00A99D",sol:"#FFD100",fondo:"#F4F6F8"},fontFamily:{sans:["var(--fuente-app)"]}}}};</script>
<style>
${css}
/* ===== Solo de la demo (variables reales de la plataforma) ===== */
html,body{height:100%;margin:0}
body{display:flex;flex-direction:column;background:var(--c-fondo,#F4F6F8);font-family:var(--fuente-app)}
.dm-barra{flex:none;display:flex;flex-wrap:wrap;align-items:center;gap:10px 16px;padding:10px 16px;background:var(--c-superficie);border-bottom:1px solid var(--c-borde);color:var(--c-texto)}
.dm-barra h1{margin:0;font-size:.95rem;font-weight:700}
.dm-tabs{display:flex;gap:6px}
.dm-tab{padding:7px 14px;border:1px solid var(--c-borde);border-radius:10px;background:var(--c-superficie);color:var(--c-texto-2);font:600 .84rem var(--fuente-app);cursor:pointer}
.dm-tab[aria-selected=true]{background:var(--c-verde-suave);border-color:var(--c-acento-texto,var(--verde-agricola));color:var(--c-acento-texto,var(--verde-agricola))}
.dm-ctl{display:flex;align-items:center;gap:6px;font-size:.8rem;color:var(--c-texto-2)}
.dm-ctl select,.dm-ctl button{padding:5px 8px;border:1px solid var(--c-borde);border-radius:8px;background:var(--c-superficie);color:var(--c-texto);font:500 .8rem var(--fuente-app);cursor:pointer}
.dm-estado{margin-left:auto;padding:5px 12px;border-radius:999px;font-size:.8rem;font-weight:700}
.dm-estado.ok{background:var(--c-verde-suave);color:var(--c-acento-texto,var(--verde-agricola))}
.dm-estado.mal{background:var(--c-rojo-suave,#fee2e2);color:var(--c-rojo-texto,#b91c1c)}
.dm-nota{flex:none;padding:8px 16px;background:var(--c-superficie-2);border-bottom:1px solid var(--c-borde);color:var(--c-texto-2);font-size:.84rem;line-height:1.45}
.dm-nota b{color:var(--c-texto)}
.dm-marco{flex:1;min-height:0;overflow:auto;padding:14px;background:var(--c-superficie-3,#e9edf1)}
.dm-marco .layout{height:var(--alto-demo,calc(100vh - 170px));border:1px solid var(--c-borde);border-radius:12px;overflow:hidden;position:relative;background:var(--c-fondo,#F4F6F8);grid-template-rows:var(--alto-topbar) minmax(0,1fr) 28px}
.dm-estadobar{grid-area:estado;display:flex;align-items:center;padding:0 14px;background:var(--c-superficie);border-top:1px solid var(--c-borde);font-size:.72rem;color:var(--c-texto-3)}
.dm-contenido{grid-area:contenido;position:relative;overflow:auto;padding:18px;color:var(--c-texto)}
.dm-contenido h2{margin:0 0 4px;font-size:1.15rem}.dm-contenido p{margin:0 0 14px;color:var(--c-texto-3);font-size:.86rem}
.sidebar .menu{scrollbar-gutter:stable}
/* Corrección del fallo real (etiquetas que se encogen a alto 0 con el menú desbordado) */
.dm-nuevo .menu > *{flex-shrink:0}

/* ================= 1. SECCIONES: resalte + conectores tipo árbol ================= */
.dm-nuevo{--dm-linea:var(--c-borde-fuerte,var(--gris-borde));--dm-verde:var(--c-acento-texto,var(--verde-agricola))}
.dm-nuevo .menu-grupo{border-radius:10px}
.dm-nuevo .menu-grupo.dm-abierto{background:color-mix(in srgb,var(--verde-agricola) 5%,transparent);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--verde-agricola) 14%,transparent);margin:2px 0}
.dm-nuevo .menu-grupo.dm-abierto > button.menu-modulo{color:var(--dm-verde);font-weight:600;box-shadow:inset 3px 0 0 var(--verde-agricola);border-radius:10px 10px 0 0}
.dm-nuevo .menu-grupo.dm-abierto > button.menu-modulo .icono:first-child{color:var(--dm-verde)}
.dm-nuevo .menu-grupo.dm-abierto > button.menu-modulo .chevron{color:var(--dm-verde)}
.dm-badge{flex:none;margin-left:auto;margin-right:2px;padding:0 7px;border-radius:999px;background:var(--c-superficie-3);color:var(--c-texto-3);font-size:.68rem;font-weight:700;line-height:1.5}
.dm-abierto .dm-badge{background:color-mix(in srgb,var(--verde-agricola) 16%,transparent);color:var(--dm-verde)}
.dm-nuevo .menu-modulo .dm-badge + .chevron{margin-left:0}
/* animación de abrir/cerrar */
.dm-colapso{display:grid;grid-template-rows:0fr;transition:grid-template-rows .22s ease}
.dm-colapso.dm-abierto{grid-template-rows:1fr}
.dm-colapso > div{overflow:hidden;min-height:0}
/* árbol */
.dm-arbol{list-style:none;margin:0 6px 6px 21px;padding:2px 0 0}
.dm-anidado{margin:0 0 2px 11px;padding:0}
.dm-li{position:relative;padding-left:12px;--mid:18px}
.dm-li.dm-li-sec{--mid:15px}
.dm-li::before{content:"";position:absolute;left:0;top:0;width:10px;height:var(--mid);border-left:1.5px solid var(--dm-linea);border-bottom:1.5px solid var(--dm-linea);border-bottom-left-radius:9px;transition:border-color .2s}
.dm-li:not(:last-child)::after{content:"";position:absolute;left:0;top:var(--mid);bottom:0;border-left:1.5px solid var(--dm-linea);transition:border-color .2s}
/* camino resaltado hasta la pantalla actual */
.dm-li.dm-ruta::before{border-left-color:var(--verde-agricola)}
.dm-li.dm-ruta::after{border-left-color:var(--verde-agricola)}
.dm-li.dm-activo::before,.dm-li.dm-li-sec.dm-contiene::before{border-left-color:var(--verde-agricola);border-bottom-color:var(--verde-agricola)}
.dm-li.dm-activo > a::before{content:"";position:absolute;left:-3px;top:calc(var(--mid) - 3.5px);width:7px;height:7px;border-radius:50%;background:var(--verde-agricola);box-shadow:0 0 0 3px color-mix(in srgb,var(--verde-agricola) 22%,transparent)}
.dm-li > a.menu-item{position:relative}
/* subtítulos (Riego, Trasplante…) como ramas */
.dm-sub{display:flex;align-items:center;gap:8px;width:100%;margin:0;padding:6px 8px;border:0;border-radius:8px;background:transparent;font:700 .7rem var(--fuente-app);letter-spacing:.07em;text-transform:uppercase;color:var(--c-texto-3);cursor:pointer;text-align:left;transition:background .15s,color .15s}
.dm-sub:hover{background:var(--c-superficie-2);color:var(--c-texto)}
.dm-sub .chevron{width:13px;height:13px;margin-left:auto;transition:transform .2s}
.dm-sub[aria-expanded=true] .chevron{transform:rotate(180deg)}
.dm-sub[aria-expanded=true]{color:var(--c-texto)}
.dm-li-sec.dm-contiene > .dm-sub{color:var(--dm-verde)}
.dm-sub .dm-badge{margin-left:auto;font-size:.64rem}
.dm-sub .dm-badge + .chevron{margin-left:0}
.dm-sub::before{content:"";flex:none;width:7px;height:7px;border-radius:50%;border:1.5px solid var(--dm-linea);background:var(--c-superficie);transition:all .2s}
.dm-sub[aria-expanded=true]::before{border-color:var(--verde-agricola);background:var(--verde-agricola)}
.dm-nuevo .dm-arbol a.menu-subitem{padding:7px 8px;font-size:.84rem;gap:9px}
.dm-nuevo .dm-arbol a.menu-subitem .icono{width:18px;height:18px}
.dm-compacto.dm-nuevo .dm-arbol a.menu-subitem{padding:4px 8px}
.dm-compacto.dm-nuevo .dm-li{--mid:14px}.dm-compacto.dm-nuevo .dm-li.dm-li-sec{--mid:13px}
.dm-compacto.dm-nuevo a.menu-item,.dm-compacto.dm-nuevo button.menu-item{padding:6px 10px}
.dm-compacto.dm-nuevo .menu{gap:0;padding:10px 12px}
.dm-vacio{margin:10px 12px;font-size:.82rem;color:var(--c-texto-3)}
mark.dm-m{background:rgba(140,198,63,.35);color:inherit;border-radius:3px;padding:0 1px}
.dm-nuevo .menu-grupo{animation:dm-entra .2s ease both}
@keyframes dm-entra{from{opacity:.4}}

/* ================= 2. BARRA DE ÍCONOS (se ocultan las letras) + panel del módulo ================= */
.dm-rail .menu{gap:2px;padding:10px 10px}
.dm-rail .menu-item{justify-content:center;padding:10px 0}
.dm-rail .menu-sep{margin:6px 6px;border-top:1px solid var(--gris-borde);height:0}
.dm-rail .menu button.menu-modulo{position:relative;padding:10px 0}
.dm-rail .menu button.menu-modulo .icono{width:24px;height:24px;color:var(--c-texto-3)}
.dm-rail .menu button.menu-modulo::after{content:"";position:absolute;right:5px;bottom:6px;border:3.5px solid transparent;border-left-color:currentColor;border-right:0;opacity:.45}
.dm-rail .menu button.menu-modulo.dm-sel{background:var(--c-verde-suave);box-shadow:inset 3px 0 0 var(--verde-agricola)}
.dm-rail .menu button.menu-modulo.dm-sel .icono{color:var(--dm-verde)}
.dm-rail .menu button.menu-modulo.dm-contiene .icono{color:var(--dm-verde)}
.dm-rail .menu button.menu-modulo.dm-contiene::before{content:"";position:absolute;right:7px;top:7px;width:6px;height:6px;border-radius:50%;background:var(--verde-agricola)}
.dm-panel{position:absolute;left:var(--ancho-sidebar-colapsado);top:0;bottom:28px;z-index:30;width:292px;display:flex;flex-direction:column;background:var(--c-superficie);border-right:1px solid var(--c-borde);box-shadow:18px 0 36px -18px rgba(15,23,42,.35);animation:dm-panel .16s ease both}
@keyframes dm-panel{from{opacity:0;transform:translateX(-8px)}}
.dm-panel.dm-ancho{width:580px}
.dm-panel-cab{display:flex;align-items:center;gap:10px;height:var(--alto-topbar);padding:0 14px;border-bottom:1px solid var(--c-borde);font-weight:700;color:var(--c-texto)}
.dm-panel-cab .icono{color:var(--dm-verde)}
.dm-panel-cab .dm-btn{margin-left:auto}
.dm-btn{padding:4px 9px;border:1px solid var(--c-borde);border-radius:8px;background:var(--c-superficie);color:var(--c-texto-2);font:600 .72rem var(--fuente-app);cursor:pointer}
.dm-btn:hover{background:var(--c-superficie-2);color:var(--c-texto)}
.dm-panel-cuerpo{flex:1;overflow:auto;padding:6px 12px 16px}
.dm-panel.dm-ancho .dm-panel-cuerpo{column-count:2;column-gap:18px}
.dm-sec{break-inside:avoid;margin-bottom:6px}
.dm-sec .dm-sec-t{display:flex;align-items:center;gap:8px;margin:12px 6px 4px;font:700 .68rem var(--fuente-app);letter-spacing:.08em;text-transform:uppercase;color:var(--c-texto-3)}
.dm-sec .dm-sec-t::after{content:"";flex:1;height:1px;background:var(--dm-linea)}
.dm-panel a.menu-item{padding:8px 10px;font-size:.86rem;justify-content:flex-start;gap:12px}
/* La regla real del menú contraído oculta los textos y centra: dentro del panel se restituyen */
.dm-rail .dm-panel .menu-texto{display:inline}
.dm-rail .dm-panel a.menu-item{justify-content:flex-start;padding:8px 10px}
.dm-rail .dm-panel .icono{width:20px;height:20px}
.dm-rail .dm-panel .menu-item .icono{color:var(--c-texto-4)}
.dm-rail .dm-panel a.menu-item.activo .icono{color:var(--dm-verde)}
.dm-fijo .dm-panel{position:relative;left:auto;box-shadow:none}
.dm-rail .sidebar-marca{cursor:default}

/* ================= 3. BOTÓN DE COLAPSAR rediseñado ================= */
#btn-colapsar{display:none !important}
/* Variante A: asa sobre el borde del menú (no ocupa nada de alto) */
.dm-asa{position:absolute;z-index:40;top:74px;left:calc(var(--ancho-sidebar) - 12px);width:24px;height:24px;display:none;align-items:center;justify-content:center;padding:0;border:1px solid var(--c-borde);border-radius:50%;background:var(--c-superficie);color:var(--c-texto-3);box-shadow:0 2px 6px rgba(15,23,42,.18);cursor:pointer;opacity:.55;transition:opacity .15s,left .2s ease,color .15s,transform .15s}
.dm-asa:hover,.dm-asa:focus-visible{opacity:1;color:var(--dm-verde);transform:scale(1.08)}
.dm-asa svg{width:14px;height:14px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round;transition:transform .2s}
.sidebar-colapsado ~ .dm-asa{left:calc(var(--ancho-sidebar-colapsado) - 12px)}
.sidebar-colapsado ~ .dm-asa svg{transform:rotate(180deg)}
.layout.dm-v-borde .dm-asa{display:flex}
.layout.dm-v-borde.dm-panel-abierto .dm-asa{opacity:0;pointer-events:none}
/* Variante B: botón dentro de la cabecera (junto al nombre); en la barra de íconos, el logo expande */
.dm-btn-cab{display:none;margin-left:auto;margin-right:12px;width:30px;height:30px;align-items:center;justify-content:center;padding:0;border:0;border-radius:8px;background:transparent;color:var(--c-texto-3);cursor:pointer}
.dm-btn-cab:hover,.dm-btn-cab:focus-visible{background:var(--c-superficie-2);color:var(--dm-verde)}
.dm-btn-cab svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
.layout.dm-v-cab:not(.sidebar-colapsado) .dm-btn-cab{display:inline-flex}
.layout.dm-v-cab.sidebar-colapsado .sidebar-marca{cursor:pointer}
.layout.dm-v-cab.sidebar-colapsado .sidebar-marca:hover{background:var(--c-superficie-2)}
</style>
</head>
<body>
<div class="dm-barra">
  <h1>AGL · Menú: propuesta 1 mejorada <span style="font-weight:500;color:var(--c-texto-3)">(demo, no cambia la plataforma)</span></h1>
  <div class="dm-tabs" role="tablist" aria-label="Versión"><button class="dm-tab" role="tab" data-v="actual" aria-selected="false">Actual</button><button class="dm-tab" role="tab" data-v="nuevo" aria-selected="true">Propuesta mejorada</button></div>
  <label class="dm-ctl">Alto de pantalla <select id="dm-alto"><option value="">Esta ventana</option><option value="695px" selected>695 px (tu pantalla al 125 %)</option><option value="1010px">1010 px (Full HD al 100 %)</option></select></label>
  <label class="dm-ctl">Botón de colapsar <select id="dm-var"><option value="borde" selected>A · Asa en el borde</option><option value="cab">B · En la cabecera</option></select></label>
  <label class="dm-ctl"><input type="checkbox" id="dm-extra"> Con Taller Mecánico (ejemplo)</label>
  <label class="dm-ctl"><input type="checkbox" id="dm-compacto"> Compacto</label>
  <button class="dm-ctl" id="dm-tema">Tema claro / oscuro</button>
  <span class="dm-estado" id="dm-estado" role="status"></span>
</div>
<div class="dm-nota" id="dm-nota"></div>
<div class="dm-marco"><div class="layout dm-nuevo dm-v-borde" id="app">
  <aside class="sidebar" aria-label="Menú principal">
    <div class="flex h-16 shrink-0 items-center border-b border-gray-100 sidebar-marca" id="marca">
      ${logo}
      <span class="menu-texto sidebar-titulo text-base font-bold text-marino">Torre Control</span>
      <button type="button" class="dm-btn-cab" id="dm-btn-cab" aria-label="Contraer menú" title="Contraer menú (Ctrl+B)"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="M9.5 4.5v15"/></svg></button>
    </div>
    <div class="sidebar-comando">
      <form id="form-tcode" class="relative" role="search" autocomplete="off">
        <span class="pointer-events-none absolute inset-y-0 left-2.5 flex items-center text-gray-400" aria-hidden="true"><svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 4 3-4 3M12 15h6"/></svg></span>
        <input id="tcode" type="text" placeholder="T-Code o buscar…" spellcheck="false" aria-label="Código de transacción (T-Code) o buscar en el menú"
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
  <button type="button" class="dm-asa" id="dm-asa" aria-label="Contraer menú" title="Contraer menú (Ctrl+B)"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg></button>
  <header class="topbar flex items-center justify-between gap-4 border-b border-gray-200 bg-white px-6">
    <nav class="migas flex min-w-0 items-center gap-2 text-sm text-gray-500" id="migas" aria-label="Ruta"></nav>
    <div class="flex shrink-0 items-center gap-3"><span class="text-xs font-semibold uppercase tracking-wider text-gray-500">Temporada</span><span class="rounded-md border border-gray-300 px-3 py-1.5 text-sm text-marino">Temporada 2026-2027</span></div>
  </header>
  <main class="dm-contenido" id="contenido"></main>
  <div class="dm-estadobar">AGL · Henry Alvarado</div>
</div></div>
<script>
const SCHEMA = ${JSON.stringify(esquema)};
const R = 'fill="currentColor" stroke="none"';
const TRAZOS = ${trazos};
const ICONO_POR_TCODE = ${porTcode};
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
const iconoDe = (n) => { const t = String(n.tcode || "").toUpperCase(); return (n.icono && n.icono !== "enlace" && TRAZOS[n.icono]) ? n.icono : (ICONO_POR_TCODE[t] || n.icono); };
function svg(nombre, clase = "icono", generico = "enlace") { const s = document.createElementNS(NS, "svg"); s.setAttribute("class", clase); s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("aria-hidden", "true"); s.innerHTML = TRAZOS[nombre] || TRAZOS[generico]; return s; }
function el(tag, props = {}, ...hijos) { const e = document.createElement(tag); for (const [k, v] of Object.entries(props)) { if (v === null || v === undefined || v === false) continue; if (k === "className") e.className = v; else if (k.startsWith("on")) e.addEventListener(k.slice(2).toLowerCase(), v); else e.setAttribute(k, v === true ? "" : v); } hijos.flat().forEach((h) => { if (h !== null && h !== undefined) e.append(h.nodeType ? h : document.createTextNode(h)); }); return e; }

let version = "nuevo", nodos = [], activo = "inicio", ruta = ["Inicio"], filtro = "";
let abiertas = new Set(["torre-control"]), rail = false, panelAbierto = null, panelFijo = false;
const subEstado = new Map();
const todosLosEnlaces = (lista = nodos, camino = []) => lista.flatMap((n) => n.tipo === "enlace" ? [{ ...n, camino }] : n.tipo === "carpeta" ? todosLosEnlaces(n.hijos, [...camino, n.titulo]) : []);
const ir = (n) => {
  activo = n.id; ruta = [...(n.camino || []), n.titulo]; if (!panelFijo) panelAbierto = null;
  const c = nodos.find((x) => x.tipo === "carpeta" && x.titulo === (n.camino || [])[0]);
  if (c) abiertas = new Set([c.id]);   // como la plataforma: la carpeta de la pantalla actual queda abierta
  pintar();
  setTimeout(() => document.querySelector("#menu a.activo")?.scrollIntoView({ block: "nearest" }), 30);   // la pantalla actual siempre a la vista
};
const coincide = (n) => !filtro || (n.titulo + " " + (n.tcode || "")).toLowerCase().includes(filtro.toLowerCase());
const resaltar = (t) => { if (!filtro) return t; const i = t.toLowerCase().indexOf(filtro.toLowerCase()); if (i < 0) return t; const f = document.createDocumentFragment(); f.append(t.slice(0, i), el("mark", { className: "dm-m" }, t.slice(i, i + filtro.length)), t.slice(i + filtro.length)); return f; };
const chev = (c = "chevron menu-texto") => svg("chevron", c);
function enlace(n, { sub = false, marca = false } = {}) {
  return el("a", { href: "#", className: "menu-item" + (sub ? " menu-subitem" : "") + (activo === n.id ? " activo" : ""), "data-nodo": n.id, title: n.tcode ? n.titulo + " (" + n.tcode + ")" : n.titulo,
    "aria-current": activo === n.id ? "page" : null, onclick: (e) => { e.preventDefault(); ir(n); } }, svg(iconoDe(n)), el("span", { className: "menu-texto" }, marca ? resaltar(n.titulo) : n.titulo));
}
const secciones = (c) => { const out = []; let s = null; c.hijos.forEach((h) => { if (h.tipo === "seccion") { s = { titulo: h.titulo, items: [] }; out.push(s); } else { if (!s) { s = { titulo: null, items: [] }; out.push(s); } s.items.push(h); } }); return out; };

/* ---------- ACTUAL (tal cual la plataforma) ---------- */
function pintarActual(m) {
  const abiertasA = abiertas;
  const construir = (lista, prof) => lista.flatMap((n) => {
    if (n.tipo === "seccion") return [el("p", { className: "menu-texto menu-seccion" }, n.titulo)];
    if (n.tipo === "enlace") { const a = enlace(n, { sub: prof > 0 }); return [prof ? el("li", {}, a) : a]; }
    const ab = abiertasA.has(n.id);
    return [el("div", { className: "menu-grupo" },
      el("button", { type: "button", className: "menu-item menu-modulo" + (ab ? " abierto" : ""), "aria-expanded": String(ab), title: n.titulo, onclick: () => { ab ? abiertasA.delete(n.id) : abiertasA.add(n.id); pintar(); } }, svg(n.icono, "icono", "carpeta"), el("span", { className: "menu-texto" }, n.titulo), chev()),
      el("ul", { className: "submenu", hidden: !ab }, ...construir(n.hijos, prof + 1)))];
  });
  m.replaceChildren(...construir(nodos, 0));
}

/* ---------- NUEVO · expandido: acordeón con árbol de conectores ---------- */
function pintarNuevo(m) {
  const hayFiltro = Boolean(filtro);
  const lista = [];
  const liItem = (h, clases = "") => el("li", { className: "dm-li " + clases, "data-id": h.id }, enlace(h, { sub: true, marca: hayFiltro }));
  const grupo = (n) => {
    const secs = secciones(n).map((s) => ({ ...s, items: s.items.filter(coincide) })).filter((s) => s.items.length);
    const total = secs.reduce((x, s) => x + s.items.length, 0);
    if (hayFiltro && !total) return null;
    const abierta = hayFiltro || abiertas.has(n.id);
    const contieneActivo = secs.some((s) => s.items.some((i) => i.id === activo));
    // Elementos del árbol: items sueltos y ramas (subtítulos). Se marca el CAMINO hasta la pantalla actual.
    const filas = []; // {tipo:'item'|'sec', ...}
    secs.forEach((s) => s.titulo ? filas.push({ tipo: "sec", s }) : s.items.forEach((h) => filas.push({ tipo: "item", h })));
    const idxActivo = filas.findIndex((f) => f.tipo === "item" ? f.h.id === activo : f.s.items.some((i) => i.id === activo));
    const construirFilas = (fs, idxA) => fs.map((f, i) => {
      const ruta = idxA >= 0 && i < idxA ? "dm-ruta" : "";
      if (f.tipo === "item") return liItem(f.h, ruta + (f.h.id === activo ? " dm-activo" : ""));
      const s = f.s; const clave = n.id + "|" + s.titulo; const conActivo = s.items.some((it) => it.id === activo);
      const plegada = !hayFiltro && (subEstado.has(clave) ? !subEstado.get(clave) : !conActivo);
      const idxI = s.items.findIndex((it) => it.id === activo);
      return el("li", { className: "dm-li dm-li-sec " + ruta + (conActivo ? " dm-contiene" : "") },
        el("button", { type: "button", className: "dm-sub", "aria-expanded": String(!plegada), onclick: () => { subEstado.set(clave, plegada); pintar(); } },
          s.titulo, el("span", { className: "dm-badge" }, String(s.items.length)), chev("chevron")),
        el("div", { className: "dm-colapso" + (plegada ? "" : " dm-abierto") }, el("div", {}, el("ul", { className: "dm-arbol dm-anidado" }, ...s.items.map((h, j) => liItem(h, (idxI >= 0 && j < idxI ? "dm-ruta " : "") + (h.id === activo ? "dm-activo" : "")))))));
    });
    return el("div", { className: "menu-grupo" + (abierta ? " dm-abierto" : "") },
      el("button", { type: "button", className: "menu-item menu-modulo" + (abierta ? " abierto" : ""), "aria-expanded": String(abierta), title: n.titulo,
        onclick: () => { abiertas = new Set(abiertas.has(n.id) ? [] : [n.id]); pintar(); } },
        svg(n.icono, "icono", "carpeta"), el("span", { className: "menu-texto" }, n.titulo),
        el("span", { className: "dm-badge" }, String(total)), chev()),
      el("div", { className: "dm-colapso" + (abierta ? " dm-abierto" : "") }, el("div", {}, el("ul", { className: "dm-arbol" }, ...construirFilas(filas, idxActivo)))));
  };
  nodos.forEach((n) => {
    if (n.tipo === "seccion") { if (!hayFiltro) lista.push(el("p", { className: "menu-texto menu-seccion" }, n.titulo)); }
    else if (n.tipo === "enlace") { if (coincide(n)) lista.push(enlace(n, { marca: hayFiltro })); }
    else { const g = grupo(n); if (g) lista.push(g); }
  });
  if (hayFiltro && !lista.length) lista.push(el("p", { className: "dm-vacio" }, "Nada coincide con «" + filtro + "»."));
  m.replaceChildren(...lista);
}

/* ---------- NUEVO · barra de íconos (letras ocultas) + panel del módulo ---------- */
function pintarRail(m) {
  const items = [];
  nodos.forEach((n) => {
    if (n.tipo === "seccion") { items.push(el("div", { className: "menu-sep", role: "separator" })); return; }
    if (n.tipo === "enlace") { items.push(enlace(n)); return; }
    const contiene = todosLosEnlaces(n.hijos).some((e) => e.id === activo);
    items.push(el("button", { type: "button", className: "menu-item menu-modulo" + (panelAbierto === n.id ? " dm-sel" : "") + (contiene ? " dm-contiene" : ""), "aria-expanded": String(panelAbierto === n.id), title: n.titulo + " (abre su panel)",
      onclick: () => { panelAbierto = panelAbierto === n.id ? null : n.id; pintar(); } }, svg(n.icono, "icono", "carpeta"), el("span", { className: "menu-texto" }, n.titulo)));
  });
  m.replaceChildren(...items);
}
function pintarPanel() {
  const previo = $("#dm-panel"); if (previo) previo.remove();
  const c = nodos.find((n) => n.id === panelAbierto); const app = $("#app");
  app.classList.toggle("dm-panel-abierto", Boolean(c && rail));
  if (!c || !rail) return;
  const secs = secciones(c);
  const cuerpo = secs.map((s) => el("div", { className: "dm-sec" }, s.titulo ? el("div", { className: "dm-sec-t" }, s.titulo) : null, ...s.items.map((h) => enlace(h, { sub: true }))));
  const ancho = c.hijos.filter((h) => h.tipo === "enlace").length > 8;
  app.append(el("div", { id: "dm-panel", className: "dm-panel" + (ancho ? " dm-ancho" : ""), role: "region", "aria-label": c.titulo },
    el("div", { className: "dm-panel-cab" }, svg(c.icono, "icono", "carpeta"), c.titulo,
      el("button", { type: "button", className: "dm-btn", title: "Dejar el panel abierto al elegir", onclick: () => { panelFijo = !panelFijo; pintar(); } }, panelFijo ? "Fijado ✓" : "Fijar"),
      el("button", { type: "button", className: "dm-btn", "aria-label": "Cerrar panel", onclick: () => { panelAbierto = null; pintar(); } }, "×")),
    el("div", { className: "dm-panel-cuerpo" }, ...cuerpo)));
}

const NOTAS = {
  actual: "<b>Así está hoy.</b> Carpetas que se quedan abiertas, sin distinguir cuál es la activa más que por el texto; el botón «<» ocupa una fila entera abajo; y al contraer, todos los ítems se vuelven una columna larga de íconos.",
  nuevo: "<b>1 · Secciones:</b> la carpeta abierta se tiñe con una barra verde y su cantidad; sus pantallas cuelgan de un <b>árbol de conectores</b> y el <b>camino verde</b> llega hasta la pantalla actual (con un punto). Los subtítulos (Riego, Trasplante…) son ramas que se pliegan con animación. &nbsp;<b>2 · Barra de íconos:</b> pulsa el botón de colapsar → solo íconos (sin letras); los módulos con ▸ abren su panel junto a la barra (dos columnas si es grande) y el que contiene tu pantalla lleva un punto verde. &nbsp;<b>3 · Botón de colapsar:</b> ya no ocupa la fila de abajo; elige A (asa sobre el borde) o B (en la cabecera). Atajo <b>Ctrl+B</b>."
};
function pintar() {
  nodos = [...SCHEMA.nodos, ...($("#dm-extra").checked ? [TALLER] : [])];
  const app = $("#app"), nuevo = version === "nuevo";
  app.classList.toggle("dm-nuevo", nuevo);
  app.classList.toggle("sidebar-colapsado", nuevo && rail);
  app.classList.toggle("dm-rail", nuevo && rail);
  app.classList.toggle("dm-compacto", nuevo && $("#dm-compacto").checked);
  app.classList.toggle("dm-fijo", nuevo && rail && panelFijo);
  app.classList.toggle("dm-v-borde", nuevo && $("#dm-var").value === "borde");
  app.classList.toggle("dm-v-cab", nuevo && $("#dm-var").value === "cab");
  $("#btn-colapsar").style.cssText = nuevo ? "display:none !important" : "";
  $("#tcode").placeholder = nuevo ? "T-Code o buscar…" : "T-Code: /TR02";
  const m = $("#menu");
  if (!nuevo) { app.classList.remove("sidebar-colapsado"); pintarActual(m); const p = $("#dm-panel"); if (p) p.remove(); app.classList.remove("dm-panel-abierto"); }
  else if (rail) { pintarRail(m); pintarPanel(); }
  else { pintarNuevo(m); const p = $("#dm-panel"); if (p) p.remove(); app.classList.remove("dm-panel-abierto"); }
  const et = rail ? "Expandir menú (Ctrl+B)" : "Contraer menú (Ctrl+B)";
  [$("#dm-asa"), $("#dm-btn-cab")].forEach((b) => { b.setAttribute("aria-label", et); b.title = et; });
  $("#marca").title = nuevo && rail && $("#dm-var").value === "cab" ? "Expandir menú (Ctrl+B)" : "";
  $("#migas").replaceChildren(...ruta.flatMap((t, i) => [i ? el("span", { className: "text-gray-300" }, "/") : null, el("span", { className: i === ruta.length - 1 ? "font-medium text-marino" : "" }, t)]).filter(Boolean));
  $("#contenido").replaceChildren(el("h2", {}, ruta.at(-1)), el("p", {}, "Pantalla de ejemplo: aquí va el contenido del módulo."),
    el("div", { className: "cat-tarjetas" }, ...["Resumen", "Pendientes", "Avisos"].map((t) => el("div", { className: "cat-tarjeta" }, el("span", { className: "cat-tarjeta-titulo" }, t), el("span", { className: "cat-tarjeta-desc" }, "Contenido de ejemplo para ver cuánto espacio queda.")))));
  $("#dm-nota").innerHTML = NOTAS[version];
  setTimeout(() => { const exceso = Math.max(0, m.scrollHeight - m.clientHeight); const e = $("#dm-estado"); const p = $("#dm-panel"); const cu = p && p.querySelector(".dm-panel-cuerpo"); const ep = cu ? Math.max(0, cu.scrollHeight - cu.clientHeight) : 0;
    const total = exceso + ep; e.className = "dm-estado " + (total ? "mal" : "ok");
    e.textContent = total ? "Con scroll: " + (exceso ? "menú +" + exceso + " px" : "") + (ep ? (exceso ? " · " : "") + "panel +" + ep + " px" : "") : "Sin scroll ✔"; }, 260);
}
const alternarRail = () => { if (version !== "nuevo") return; rail = !rail; panelAbierto = null; filtro = ""; $("#tcode").value = ""; pintar(); };
document.querySelectorAll(".dm-tab").forEach((b) => b.addEventListener("click", () => { version = b.dataset.v; rail = false; panelAbierto = null; filtro = ""; document.querySelectorAll(".dm-tab").forEach((x) => x.setAttribute("aria-selected", String(x === b))); if (version === "actual") abiertas = new Set(["torre-control"]); pintar(); }));
$("#dm-alto").addEventListener("change", (e) => { e.target.value ? $("#app").style.setProperty("--alto-demo", e.target.value) : $("#app").style.removeProperty("--alto-demo"); pintar(); });
["#dm-var", "#dm-extra", "#dm-compacto"].forEach((s) => $(s).addEventListener("change", pintar));
$("#dm-tema").addEventListener("click", () => { const d = document.documentElement; d.dataset.theme = d.dataset.theme === "dark" ? "light" : "dark"; pintar(); });
$("#dm-asa").addEventListener("click", alternarRail);
$("#dm-btn-cab").addEventListener("click", (e) => { e.stopPropagation(); alternarRail(); });
$("#marca").addEventListener("click", () => { if (version === "nuevo" && rail && $("#dm-var").value === "cab") alternarRail(); });
$("#btn-comando").addEventListener("click", alternarRail);
$("#form-tcode").addEventListener("submit", (e) => { e.preventDefault(); const q = $("#tcode").value.trim().toLowerCase(); const t = todosLosEnlaces().find((n) => (n.tcode || "").toLowerCase() === q); if (t) { ir(t); $("#tcode").value = ""; filtro = ""; pintar(); } });
$("#tcode").addEventListener("input", (e) => { if (version !== "nuevo") return; const v = e.target.value.trim(); filtro = v.startsWith("/") ? "" : v; pintar(); });
$("#tcode").addEventListener("keydown", (e) => { if (e.key === "Escape") { e.target.value = ""; filtro = ""; pintar(); } });
document.addEventListener("keydown", (e) => {
  if (e.ctrlKey && e.key.toLowerCase() === "b") { e.preventDefault(); alternarRail(); return; }
  if (e.key === "Escape" && panelAbierto && !panelFijo) { panelAbierto = null; pintar(); } });
document.addEventListener("mousedown", (e) => { if (rail && panelAbierto && !panelFijo && !e.target.closest("#dm-panel, .sidebar, #dm-asa")) { panelAbierto = null; pintar(); } });
pintar();
</script>
</body></html>`;
fs.writeFileSync(SALIDA, html, "utf8");
console.log("OK", SALIDA, Math.round(html.length / 1024) + " KB");
