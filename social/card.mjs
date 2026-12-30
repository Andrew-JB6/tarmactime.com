// Approved v2 Instagram/LinkedIn job card (Dec 29, 2026). 1080x1350.
// Photo on top fading into black; employer · location, sentence-case title,
// gold pay line only when pay is disclosed, 1–2 detail lines, TARMACTIME.COM
// wordmark bottom right. No SOURCED tag, no pills, no icons, no frame.

import { escapeHtml } from "../scripts/html-utils.mjs";

export const CARD_WIDTH = 1080;
export const CARD_HEIGHT = 1350;
export const PHOTO_POSITION = "center 30%";

export const CARD_CSS = `
@font-face{font-family:"Outfit";src:url("/fonts/Outfit-VariableFont_wght.ttf");font-weight:100 900}
@font-face{font-family:"Cormorant Garamond";src:url("/fonts/CormorantGaramond-VariableFont_wght.ttf");font-weight:300 700}
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:1080px;height:1350px;overflow:hidden;background:#0B0B0B;-webkit-font-smoothing:antialiased}
.card{position:relative;width:1080px;height:1350px;overflow:hidden;background:#0B0B0B}
.photo{position:absolute;left:0;right:0;top:0;height:830px;overflow:hidden}
.photo img{width:100%;height:100%;object-fit:cover}
.photo:after{content:"";position:absolute;inset:0;background:linear-gradient(to bottom,rgba(11,11,11,0.35) 0%,rgba(11,11,11,0) 18%,rgba(11,11,11,0) 70%,#0B0B0B 100%)}
.bottom{position:absolute;left:80px;right:80px;top:840px}
.meta{font-family:"Outfit";font-weight:400;font-size:28px;color:rgba(239,230,212,0.72);margin-bottom:22px}
h1{font-family:"Outfit";font-weight:600;font-size:92px;line-height:1.02;letter-spacing:-0.015em;color:#FFFFFF;margin-bottom:44px}
.pay{font-family:"Outfit";font-weight:500;font-size:34px;color:#C9A24A;margin-bottom:16px}
.line{font-family:"Outfit";font-weight:400;font-size:28px;line-height:1.35;color:rgba(239,230,212,0.88);max-width:500px}
.mark{position:absolute;right:80px;bottom:82px;text-align:right}
.wm{font-family:"Cormorant Garamond";font-weight:600;font-size:30px;letter-spacing:0.2em;text-transform:uppercase;color:#C9A24A;line-height:1;margin-bottom:0}
`;

const HOURS_RE = /\b(\d[\d,]*\s*(?:TT|PIC|hours?|hrs)|TT|PIC|total time|turbine|multi-engine)\b/i;
const CERT_RE = /\b(ATP|commercial|instrument|medical|certificate|CFI|CFII|MEI|type rating)\b/i;
const SKIP_DETAIL_RE = /\b(live within|willing to relocate|passport|green card|call-?out)\b/i;

export function payDisclosed(job) {
  const pay = String(job?.payText || "").trim();
  if (!pay) return false;
  if (job?.payUnit === "bonus") return false;
  return true;
}

export function formatPay(job) {
  if (!payDisclosed(job)) return "";
  return String(job.payText)
    .trim()
    .replace(/\/year$/i, "")
    .replace(/\/yr$/i, "");
}

export function shortLocation(job) {
  const location = String(job?.location || "").trim();
  if (!location) return job?.state ? String(job.state) : "";
  const icaos = [...location.matchAll(/\(([A-Z]{3,4})\)/g)].map((match) => match[1]);
  if (icaos.length >= 2) return icaos.join(" · ");
  return location.replace(/\s*\([A-Z0-9]{3,4}\)\s*$/g, "").trim();
}

export function splitTitle(job) {
  const title = String(job?.title || "").trim();
  const comma = title.indexOf(",");
  if (comma > 0) {
    return {
      role: title.slice(0, comma).trim(),
      aircraft: title.slice(comma + 1).trim(),
    };
  }
  return {
    role: String(job?.seat || title).trim(),
    aircraft: String(job?.aircraftModel || job?.aircraftNames?.[0] || "").trim(),
  };
}

export function cardHeadline(job) {
  const { role, aircraft } = splitTitle(job);
  if (aircraft && role) return `${aircraft}<br/>${role}`;
  return role || aircraft || job?.title || "";
}

function uniqueLines(items) {
  const seen = new Set();
  const out = [];
  for (const item of items) {
    const text = String(item || "").replace(/\s+/g, " ").trim();
    if (!text) continue;
    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(text);
  }
  return out;
}

export function detailLines(job) {
  const requirements = uniqueLines(job?.requirements || []);
  const certs = uniqueLines(job?.certs || []);
  const hours = [];
  const quals = [];

  for (const item of requirements) {
    if (SKIP_DETAIL_RE.test(item)) continue;
    if (HOURS_RE.test(item)) hours.push(item);
    else if (CERT_RE.test(item)) quals.push(item);
  }
  for (const item of certs) {
    if (SKIP_DETAIL_RE.test(item)) continue;
    if (!hours.includes(item) && !quals.includes(item)) quals.push(item);
  }

  if (!hours.length && job?.hoursText) hours.push(String(job.hoursText).trim());

  const lines = [];
  if (hours.length) lines.push(hours.slice(0, 3).join(" · "));
  if (quals.length) lines.push(quals.slice(0, 3).join(" · "));
  if (!lines.length && requirements.length) {
    lines.push(requirements.filter((item) => !SKIP_DETAIL_RE.test(item)).slice(0, 2).join(" · "));
  }
  return lines.filter(Boolean).slice(0, 2);
}

export function photoForJob(job, photoExists) {
  const families = job?.aircraftFamilies || [];
  for (const family of families) {
    if (family && photoExists(`${family}.jpg`)) return `${family}.jpg`;
  }
  return "fallback.jpg";
}

export function cardModel(job, photoFile = "fallback.jpg") {
  return {
    photo: photoFile,
    pos: PHOTO_POSITION,
    meta: [job.employer, shortLocation(job)].filter(Boolean).join(" · "),
    head: cardHeadline(job),
    pay: formatPay(job),
    lines: detailLines(job),
  };
}

export function cardHtml(model) {
  const lines = (model.lines || []).map((line) => `<div class="line">${escapeHtml(line)}</div>`).join("");
  const pay = model.pay ? `<div class="pay">${escapeHtml(model.pay)}</div>` : "";
  const head = String(model.head || "")
    .split(/<br\s*\/?>/i)
    .map((part) => escapeHtml(part))
    .join("<br/>");
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>${CARD_CSS}</style></head><body><div class="card">
<div class="photo"><img src="/photos/${escapeHtml(model.photo)}" style="object-position:${escapeHtml(model.pos || PHOTO_POSITION)}"/></div>
<div class="bottom"><div class="meta">${escapeHtml(model.meta)}</div><h1>${head}</h1>${pay}${lines}</div>
<div class="mark"><div class="wm">tarmactime.com</div></div>
</div></body></html>`;
}
