const OUT_W = 2822;
const OUT_H = 3024;
const PLATES = [
  "bg-desk.jpg", "bg-desk2.jpg", "bg-desk3.jpg", "bg-desk4.jpg", "bg-desk5.jpg",
  "bg-desk6.jpeg", "bg-desk7.jpg", "bg-desk8.jpg", "bg-desk10.jpg", "bg-desk11.jpeg",
  "bg-desk12.jpeg", "bg-floor-gray.jpg", "bg-floor-yellow.jpg", "bg-paper1.jpg", "bg-sheet.jpg",
];

const $ = (s) => document.querySelector(s);
const state = { tpl: null, bg: PLATES[6], customBg: null, photoData: null, sigData: null };
window.state = state;

init();

async function init() {
  try {
    const f = new FontFace("ZQK", "url(/fonts/ZQKfreefont-2.ttf)");
    await f.load();
    document.fonts.add(f);
  } catch (e) { /* falls back to monospace */ }
  await Promise.all(Object.keys(FONT_FILES).map(ensureFont));
  window.__docmap = await fetch("/docmap.json").then((r) => r.json()).catch(() => ({}));
  const el = await fetch("/templates.json?v=1").then((r) => r.json());
  const sel = $("#tpl");
  sel.innerHTML = Object.entries(el)
    .map(([k, v]) => `<option value="${k}">${v.name}</option>`)
    .join("");
  sel.onchange = () => selectTemplate(sel.value);
  selectTemplate(sel.value);

  $("#bgs").innerHTML = PLATES.map(
    (p, i) => `<img src="/plates/${p}" data-p="${p}" class="bg${i === 6 ? " on" : ""}" alt="">`
  ).join("");
  $("#bgs").onclick = (e) => {
    const img = e.target.closest("img");
    if (!img) return;
    document.querySelectorAll(".bg").forEach((b) => b.classList.remove("on"));
    img.classList.add("on");
    state.bg = img.dataset.p;
    state.customBg = null;
  };

  $("#temp").oninput = () => ($("#otemp").value = $("#temp").value + "K");
  $("#exp").oninput = () => ($("#oexp").value = Number($("#exp").value).toFixed(1) + "EV");

  const devs = await fetch("/api/devices").then((r) => r.json());
  $("#device").innerHTML += devs.map((d) => `<option value="${d}">${d.replace("|", " ")}</option>`).join("");

  $("#photo").onchange = (e) => readFile(e.target.files[0], (d) => (state.photoData = d));
  const bgInput = $("#bgfile");
  bgInput.addEventListener("change", () => {
    const file = bgInput.files && bgInput.files[0];
    if (!file) return;
    const fr = new FileReader();
    fr.onload = () => {
      state.customBg = fr.result;
      document.querySelectorAll(".bg").forEach((b) => b.classList.remove("on"));
      $("#status").textContent = "Fundo customizado carregado: " + file.name;
    };
    fr.readAsDataURL(file);
  });

  setupSig();
  $("#sigclear").onclick = () => { const c = $("#sig"); c.getContext("2d").clearRect(0, 0, c.width, c.height); state.sigData = null; };
  $("#go").onclick = generate;
}

function readFile(file, cb) {
  if (!file) return;
  const fr = new FileReader();
  fr.onload = () => cb(fr.result);
  fr.readAsDataURL(file);
}

function selectTemplate(key) {
  state.tpl = key;
  const tpl = window.__tplCache?.[key];
  fetch("/templates.json").then((r) => r.json()).then((all) => {
    window.__tplCache = all;
    const t = all[key];
    $("#fields").innerHTML = t.fields
      .map((f) => {
        const type = f.type === "calendar" ? "date" : "text";
        const ph = (f.placeholder || "").replace(/"/g, "&quot;");
        const req = f.optional ? "" : "required";
        return `<label class="lbl">${f.label}${f.optional ? " <em>opcional</em>" : ""}
          <input data-key="${f.key}" type="${type}" placeholder="${ph}" ${req}></label>`;
      })
      .join("");
  });
}

function setupSig() {
  const c = $("#sig");
  const ctx = c.getContext("2d");
  ctx.lineWidth = 3;
  ctx.lineCap = "round";
  ctx.strokeStyle = "#111";
  let drawing = false;
  const pos = (e) => {
    const r = c.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * c.width, ((e.clientY - r.top) / r.height) * c.height];
  };
  c.onpointerdown = (e) => { drawing = true; ctx.beginPath(); ctx.moveTo(...pos(e)); };
  c.onpointermove = (e) => { if (drawing) { ctx.lineTo(...pos(e)); ctx.stroke(); } };
  c.onpointerup = () => { if (drawing) { drawing = false; state.sigData = c.toDataURL("image/png"); } };
}

function values() {
  const v = {};
  document.querySelectorAll("#fields input").forEach((i) => (v[i.dataset.key] = i.value.trim()));
  return v;
}

/** Custom background pipeline, byte-for-byte the client-side steps the service uses. */
async function prepareBg() {
  const src = state.customBg ? await load(state.customBg) : await load("/plates/" + state.bg);
  const temp = Number($("#temp").value);
  const exp = Number($("#exp").value);
  if (!state.customBg) return src;

  const targetH = 3000;
  const scale = targetH / src.height;
  const resizedW = Math.round(src.width * scale);
  const cropNeeded = resizedW > 4000;
  const outW = cropNeeded ? 4000 : resizedW;
  const c = document.createElement("canvas");
  c.width = outW; c.height = targetH;
  const ctx = c.getContext("2d");
  if (cropNeeded) {
    const sx = ((resizedW - 4000) / 2) / scale;
    ctx.drawImage(src, sx, 0, 4000 / scale, src.height, 0, 0, 4000, targetH);
  } else {
    ctx.drawImage(src, 0, 0, src.width, src.height, 0, 0, resizedW, targetH);
  }
  if (temp !== 5500 || exp !== 0) adjust(ctx, outW, targetH, temp, exp);
  if (state.customBg) {
    const img = ctx.getImageData(0, 0, outW, targetH);
    saturate(img.data, 0.85);
    ctx.putImageData(img, 0, 0);
  }
  return c;
}

function adjust(ctx, w, h, temp, exp) {
  const d = ctx.getImageData(0, 0, w, h);
  const px = d.data;
  const ef = Math.pow(2, exp);
  const td = (temp - 5500) / 2800;
  const rS = 1 + Math.max(0, td) * 0.2;
  const bS = 1 + Math.max(0, -td) * 0.2;
  const gS = 1 - Math.abs(td) * 0.05;
  for (let i = 0; i < px.length; i += 4) {
    px[i] = clamp(px[i] * rS * ef);
    px[i + 1] = clamp(px[i + 1] * gS * ef);
    px[i + 2] = clamp(px[i + 2] * bS * ef);
  }
  ctx.putImageData(d, 0, 0);
}

function saturate(px, m) {
  for (let i = 0; i < px.length; i += 4) {
    const r = px[i], g = px[i + 1], b = px[i + 2];
    const gray = r * 0.3086 + g * 0.6094 + b * 0.082;
    px[i] = clamp(gray + (r - gray) * m);
    px[i + 1] = clamp(gray + (g - gray) * m);
    px[i + 2] = clamp(gray + (b - gray) * m);
  }
}

const clamp = (v) => (v > 255 ? 255 : v < 0 ? 0 : v);

const FONT_FILES = {
  ZQK: "/fonts/ZQKfreefont-2.ttf",
  HFBUBU: "/fonts/HFBUBU-B-2.ttf",
  Furore: "/fonts/Furore-2.otf",
  Digital: "/fonts/digital.ttf",
};
const FONT_STACK = {
  ZQK: "ZQK, monospace",
  HFBUBU: "HFBUBU, sans-serif",
  Furore: "Furore, sans-serif",
  Digital: "Digital, monospace",
  ARIAL: "Arial, Helvetica, sans-serif",
  ARIALUNI: "'Arial Unicode MS', Arial, sans-serif",
  JP: "'Hiragino Sans', 'Hiragino Kaku Gothic ProN', 'Yu Gothic', Meiryo, 'Noto Sans JP', sans-serif",
};
const loadedFonts = {};
function ensureFont(fam) {
  loadedFonts[fam] = loadedFonts[fam] || (async () => {
    const file = FONT_FILES[fam];
    if (!file) return;
    try {
      const f = new FontFace(fam, "url(" + file + ")");
      await f.load();
      document.fonts.add(f);
    } catch (e) { /* fallback stack */ }
  })();
  return loadedFonts[fam];
}

const MON = ["JAN","FEB","MAR","APR","MAY","JUN","JUL","AUG","SEP","OCT","NOV","DEC"];
const TRM = ["OCA","ŞUB","MAR","NİS","MAY","HAZ","TEM","AĞU","EYL","EKİ","KAS","ARA"];
const UAM = ["СІЧ","ЛЮТ","БЕР","КВІ","ТРА","ЧЕР","ЛИП","СЕР","ВЕР","ЖОВ","ЛИС","ГРУ"];
function fmtDate(iso, fmt) {
  if (!fmt || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const [y, m, d] = iso.split("-").map(Number);
  const M = MON[m - 1], M3 = M[0] + M.slice(1).toLowerCase();
  const sw = (f) => f
    .replace(/yyyy/g, String(y))
    .replace(/yy/g, String(y).slice(2))
    .replace(/MON/g, M)
    .replace(/Mmm/g, M3)
    .replace(/mmm/g, M3)
    .replace(/MM/g, String(m).padStart(2, "0"))
    .replace(/mm/g, String(m).padStart(2, "0"))
    .replace(/dd/g, String(d).padStart(2, "0"))
    .replace(/d(?![a-z])/g, String(d));
  if (fmt === "tr") return String(d).padStart(2, "0") + " " + TRM[m - 1] + "/" + M + " " + y;
  if (fmt === "ua") return String(d).padStart(2, "0") + " " + UAM[m - 1] + "/" + M + " " + String(y).slice(2);
  if (fmt === "cj") return String(d) + "/" + String(m) + "/" + y;
  return sw(fmt);
}
window.__fmtDate = fmtDate;
const DATE_KEYS = new Set(["Birthday", "Date of Issue", "Date of Expiry"]);

function drawSlots(ctx, t, v, art, dx, dy, dw, dh) {
  if (!t.slots || !t.slots.length) return;
  const sx = dw / t.design[0];
  const sy = dh / t.design[1];
  ctx.save();
  ctx.beginPath();
  ctx.rect(dx, dy, dw, dh);
  ctx.clip();
  const items = [];
  for (const slot of t.slots) {
    let val = v[slot.key];
    if (!val) continue;
    if (DATE_KEYS.has(slot.key)) val = fmtDate(val, t.datefmt);
    val = val.toUpperCase();
    const fam = FONT_STACK[slot.font] ? slot.font : (t.font || "ZQK");
    const px = dx + slot.x * sx;
    const py = dy + slot.y * sy;
    const size = slot.size * sy;
    items.push({ val, px, py, size, stack: FONT_STACK[fam] || FONT_STACK.ZQK });
  }
  // pass 1: blur patches
  for (const it of items) {
    const padX = 14 * sx;
    const patchX = Math.max(dx, it.px - padX);
    const patchY = Math.max(dy, it.py - it.size * 1.3);
    const patchW = Math.min(dx + dw - patchX, Math.max(it.val.length * it.size * 0.66, 30 * sx) + padX * 2);
    const patchH = Math.min(dy + dh - patchY, it.size * 1.75);
    ctx.save();
    ctx.filter = "blur(" + Math.max(2, Math.round(it.size * 0.12)) + "px)";
    ctx.drawImage(art, (patchX - dx) / sx, (patchY - dy) / sy, patchW / sx, patchH / sy,
                  patchX, patchY, patchW, patchH);
    ctx.fillStyle = "rgba(255,255,255,0.40)";
    ctx.fillRect(patchX, patchY, patchW, patchH);
    ctx.restore();
  }
  // pass 2: texts
  ctx.fillStyle = "#1b1b20";
  ctx.textBaseline = "alphabetic";
  for (const it of items) {
    ctx.font = Math.round(it.size) + "px " + it.stack;
    ctx.fillText(it.val, it.px, it.py + it.size * 0.85);
  }
  ctx.restore();
}

function load(src) {
  return new Promise((res, rej) => {
    const i = new Image();
    i.crossOrigin = "anonymous";
    i.onload = () => res(i);
    i.onerror = rej;
    i.src = src;
  });
}

async function generate() {
  const t = window.__tplCache[state.tpl];
  const v = values();
  const btn = $("#go");
  btn.disabled = true;
  $("#status").textContent = "Compondo…";

  try {
    const [bg, art] = await Promise.all([prepareBg(), load("/art/" + t.art)]);
    const dm = (window.__docmap || {})[t.slug] || {};
    let artSrc = art;
    if (dm.doc_crop) {                       // photo-style demo: crop to the document quad
      const [cx, cy, cw, ch] = dm.doc_crop.map((n) => Math.round(n));
      const c2 = document.createElement("canvas");
      c2.width = cw; c2.height = ch;
      c2.getContext("2d").drawImage(art, cx, cy, cw, ch, 0, 0, cw, ch);
      artSrc = c2;
    }
    const box = dm.photo || [0.06, 0.20, 0.29, 0.36];
    window.__dbg = { slug: t.slug, hasDm: !!dm.photo, box, tpl: state.tpl };
    const c = document.createElement("canvas");
    c.width = OUT_W; c.height = OUT_H;
    const ctx = c.getContext("2d");

    // background: cover the doc canvas
    const bs = Math.max(OUT_W / bg.width, OUT_H / bg.height);
    ctx.drawImage(bg, (OUT_W - bg.width * bs) / 2, (OUT_H - bg.height * bs) / 2, bg.width * bs, bg.height * bs);

    const dw = OUT_W, dh = OUT_H, dx = 0, dy = 0;
    ctx.drawImage(art, 0, 0, OUT_W, OUT_H);
    if (state.photoData) {
      const ph = await load(state.photoData);
      const pw = box[2] * OUT_W, phh = box[3] * OUT_H;
      const px = box[0] * OUT_W, py = box[1] * OUT_H;
      ctx.save();
      ctx.beginPath();
      ctx.rect(px, py, pw, phh);
      ctx.clip();
      const sc = Math.max(pw / ph.width, phh / ph.height);
      ctx.drawImage(ph, px + (pw - ph.width * sc) / 2, py + (phh - ph.height * sc) / 2, ph.width * sc, ph.height * sc);
      ctx.restore();
    }
    if (state.sigData) {
      const sig = await load(state.sigData);
      const sw = box[2] * OUT_W * 0.85, sh = sw * 0.30;
      const sx2 = box[0] * OUT_W + box[2] * OUT_W * 1.06;
      const sy2 = box[1] * OUT_H + box[3] * OUT_H * 0.42;
      ctx.save();
      ctx.globalAlpha = 0.92;
      ctx.drawImage(sig, sx2, sy2, sw, sh);
      ctx.restore();
    }

    drawSlots(ctx, t, v, art, dx, dy, dw, dh);

    const temp = Number($("#temp").value);
    const exp = Number($("#exp").value);
    if (temp !== 5500 || exp !== 0) adjust(ctx, OUT_W, OUT_H, temp, exp);

    $("#stage").innerHTML = "";
    const small = document.createElement("canvas");
    small.width = 640; small.height = 686;
    small.getContext("2d").drawImage(c, 0, 0, 640, 686);
    small.className = "shot";
    $("#stage").appendChild(small);

    $("#status").textContent = "Codificando q0.95 + EXIF…";
    const blob = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.95));
    if (!blob) throw new Error("canvas toBlob devolveu null");
    const res = await fetch("/api/encode", {
      method: "POST",
      headers: {
        "content-type": "image/jpeg",
        "x-width": String(OUT_W),
        "x-height": String(OUT_H),
        "x-device": $("#device").value,
      },
      body: blob,
    });
    if (!res.ok) {
      const body = await res.text();
      throw new Error(`HTTP ${res.status}: ${body.slice(0, 120)}`);
    }

    const out = await res.blob();
    const url = URL.createObjectURL(out);
    const a = $("#dl");
    a.href = url;
    a.download = `${t.slug}-${Date.now()}.jpg`;
    a.classList.remove("hidden");
    const meta = `${(out.size / 1024).toFixed(0)} KB · ${res.headers.get("x-width")}×${res.headers.get("x-height")} · EXIF ${$("#device").value || "aleatório"}`;
    $("#status").textContent = "Pronto — " + meta;
    window.__last = { blob: out, padding: 1 };
  } catch (e) {
    $("#status").textContent = "Falhou: " + (e && e.message ? e.message : String(e));
  } finally {
    btn.disabled = false;
  }
}
