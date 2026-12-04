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

function drawSlots(ctx, t, v, art, dx, dy, dw, dh) {
  if (!t.slots || !t.slots.length) return;
  const sx = dw / t.design[0];
  const sy = dh / t.design[1];
  ctx.save();
  ctx.beginPath();
  ctx.rect(dx, dy, dw, dh);
  ctx.clip();
  ctx.font = `${Math.round(12 * sy)}px ZQK, monospace`;
  ctx.fillStyle = "#1b1b20";
  ctx.textBaseline = "alphabetic";
  for (const slot of t.slots) {
    const val = v[slot.key];
    if (!val) continue;
    const px = dx + slot.x * sx;
    const py = dy + slot.y * sy;
    const size = slot.size * sy;
    const padX = 8 * sx;
    const patchX = Math.max(dx, px - padX);
    const patchY = Math.max(dy, py - size * 1.25);
    const patchW = Math.min(dx + dw - patchX, Math.max(val.length * size * 0.62, 30 * sx) + padX * 2);
    const patchH = Math.min(dy + dh - patchY, size * 1.75);
    ctx.save();
    ctx.filter = "blur(" + Math.max(1, Math.round(size * 0.09)) + "px)";
    ctx.drawImage(art, (patchX - dx) / sx, (patchY - dy) / sy, patchW / sx, patchH / sy,
                  patchX, patchY, patchW, patchH);
    ctx.restore();
    ctx.font = Math.round(size) + "px ZQK, monospace";
    ctx.fillText(val.toUpperCase(), px, py + size * 0.85);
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
    const c = document.createElement("canvas");
    c.width = OUT_W; c.height = OUT_H;
    const ctx = c.getContext("2d");

    // background: cover the doc canvas
    const bs = Math.max(OUT_W / bg.width, OUT_H / bg.height);
    ctx.drawImage(bg, (OUT_W - bg.width * bs) / 2, (OUT_H - bg.height * bs) / 2, bg.width * bs, bg.height * bs);

    const dw = OUT_W, dh = OUT_H, dx = 0, dy = 0;
    ctx.drawImage(art, 0, 0, OUT_W, OUT_H);
    drawSlots(ctx, t, v, art, dx, dy, dw, dh);

    if (state.photoData) {
      const ph = await load(state.photoData);
      const pw = OUT_W * 0.29, phh = pw * 1.28;
      const px = OUT_W * 0.055, py = OUT_H * 0.20;
      ctx.save();
      ctx.beginPath();
      ctx.rect(px, py, pw, phh);
      ctx.clip();
      const s = Math.max(pw / ph.width, phh / ph.height);
      ctx.drawImage(ph, px + (pw - ph.width * s) / 2, py + (phh - ph.height * s) / 2, ph.width * s, ph.height * s);
      ctx.restore();
    }
    if (state.sigData) {
      const sig = await load(state.sigData);
      ctx.drawImage(sig, OUT_W * 0.06, OUT_H * 0.80, OUT_W * 0.26, OUT_W * 0.086);
    }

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
