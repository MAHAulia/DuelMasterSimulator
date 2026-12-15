import * as THREE from 'three';
import { CARDS, CIVILIZATIONS, getCardCivilizations } from '../shared/cards.js';

const frontCache = new Map();
let backTextureCache = null;

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function wrapText(ctx, text, x, y, maxWidth, lineHeight) {
  const words = text.split(' ');
  let line = '';
  let currY = y;
  for (let n = 0; n < words.length; n++) {
    const testLine = line + words[n] + ' ';
    const metrics = ctx.measureText(testLine);
    if (metrics.width > maxWidth && n > 0) {
      ctx.fillText(line.trim(), x, currY);
      line = words[n] + ' ';
      currY += lineHeight;
    } else {
      line = testLine;
    }
  }
  if (line.trim()) ctx.fillText(line.trim(), x, currY);
}

function drawProceduralArt(ctx, def, civ, ax, ay, aw, ah) {
  ctx.save();
  roundRect(ctx, ax, ay, aw, ah, 12);
  ctx.clip();

  // Base atmospheric gradient
  const bg = ctx.createRadialGradient(ax + aw * 0.5, ay + ah * 0.45, 20, ax + aw * 0.5, ay + ah * 0.5, aw * 0.8);
  bg.addColorStop(0, civ.accent);
  bg.addColorStop(0.55, civ.color);
  bg.addColorStop(1, '#09090f');
  ctx.fillStyle = bg;
  ctx.fillRect(ax, ay, aw, ah);

  // Subtle energy rays
  ctx.save();
  ctx.translate(ax + aw / 2, ay + ah / 2);
  ctx.strokeStyle = 'rgba(255,255,255,0.14)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 12; i++) {
    ctx.rotate((Math.PI * 2) / 12);
    ctx.beginPath();
    ctx.moveTo(24, 0);
    ctx.lineTo(aw, 0);
    ctx.stroke();
  }
  ctx.restore();

  // Deterministic seed from card id
  let seed = 0;
  for (let i = 0; i < def.id.length; i++) seed += def.id.charCodeAt(i) * (i + 3);

  const cx = ax + aw / 2;
  const cy = ay + ah / 2;

  if (def.type === 'spell') {
    // Arcane magic circle
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cx, cy, 85, 0, Math.PI * 2);
    ctx.stroke();

    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, 62, 0, Math.PI * 2);
    ctx.stroke();

    // Star / rune polygon
    const pts = 5 + (seed % 3);
    ctx.beginPath();
    for (let i = 0; i <= pts; i++) {
      const angle = (i * 2 * Math.PI * 2) / pts - Math.PI / 2;
      const px = cx + Math.cos(angle) * 80;
      const py = cy + Math.sin(angle) * 80;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.strokeStyle = '#ffffff';
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.fill();
    ctx.stroke();
  } else {
    // Creature silhouette + glowing eyes/aura
    ctx.fillStyle = 'rgba(10, 10, 18, 0.72)';
    ctx.beginPath();
    if (def.artStyle === 'dragon' || def.artStyle === 'angel' || def.artStyle === 'demon') {
      // Wings + horned silhouette
      ctx.moveTo(cx, cy - 75);
      ctx.lineTo(cx + 30, cy - 35);
      ctx.lineTo(cx + 125, cy - 80);
      ctx.lineTo(cx + 95, cy + 20);
      ctx.lineTo(cx + 45, cy + 85);
      ctx.lineTo(cx - 45, cy + 85);
      ctx.lineTo(cx - 95, cy + 20);
      ctx.lineTo(cx - 125, cy - 80);
      ctx.lineTo(cx - 30, cy - 35);
      ctx.closePath();
    } else if (def.artStyle === 'guardian' || def.artStyle === 'shield_spirit') {
      // Armored shield/golem silhouette
      ctx.moveTo(cx, cy - 85);
      ctx.lineTo(cx + 85, cy - 40);
      ctx.lineTo(cx + 70, cy + 65);
      ctx.lineTo(cx, cy + 95);
      ctx.lineTo(cx - 70, cy + 65);
      ctx.lineTo(cx - 85, cy - 40);
      ctx.closePath();
    } else {
      // Dynamic creature/warrior silhouette
      ctx.moveTo(cx, cy - 82);
      ctx.lineTo(cx + 60, cy - 25);
      ctx.lineTo(cx + 95, cy + 30);
      ctx.lineTo(cx + 40, cy + 85);
      ctx.lineTo(cx - 40, cy + 85);
      ctx.lineTo(cx - 95, cy + 30);
      ctx.lineTo(cx - 60, cy - 25);
      ctx.closePath();
    }
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(255,255,255,0.6)';
    ctx.stroke();

    // Glowing eyes
    ctx.fillStyle = '#ffffff';
    ctx.shadowColor = civ.accent;
    ctx.shadowBlur = 16;
    ctx.beginPath();
    ctx.arc(cx - 16, cy - 22, 6, 0, Math.PI * 2);
    ctx.arc(cx + 16, cy - 22, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
  }

  // Particles
  for (let i = 0; i < 14; i++) {
    const px = ax + ((seed * (i + 7) * 37) % aw);
    const py = ay + ((seed * (i + 13) * 53) % ah);
    const r = 2 + (i % 4);
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

export function getCardFrontTexture(cardId) {
  if (frontCache.has(cardId)) return frontCache.get(cardId);
  const def = CARDS[cardId];
  if (!def) return getCardBackTexture();

  const civ = CIVILIZATIONS[getCardCivilizations(def)[0]] || CIVILIZATIONS.fire;
  const W = 512;
  const H = 720;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  // Outer card frame
  const frameGrad = ctx.createLinearGradient(0, 0, W, H);
  frameGrad.addColorStop(0, civ.dark);
  frameGrad.addColorStop(0.5, '#111827');
  frameGrad.addColorStop(1, civ.dark);
  ctx.fillStyle = frameGrad;
  roundRect(ctx, 0, 0, W, H, 26);
  ctx.fill();

  // Glowing inner border
  ctx.lineWidth = 8;
  ctx.strokeStyle = civ.color;
  roundRect(ctx, 10, 10, W - 20, H - 20, 20);
  ctx.stroke();

  // Header bar (Name)
  ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
  roundRect(ctx, 26, 26, W - 52, 58, 12);
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = civ.accent;
  ctx.stroke();

  // Mana cost orb
  ctx.fillStyle = civ.color;
  ctx.beginPath();
  ctx.arc(58, 55, 24, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 28px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(def.cost), 58, 56);

  // Card Name
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 22px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(def.name, 94, 55, W - 165);

  // Civ symbol at top right
  ctx.font = '24px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(civ.symbol, W - 52, 55);

  // Art window
  drawProceduralArt(ctx, def, civ, 28, 96, W - 56, 310);

  // Race / Type bar
  ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
  roundRect(ctx, 28, 418, W - 56, 40, 8);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = civ.accent;
  ctx.font = 'bold 18px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(`${civ.name.toUpperCase()}  •  ${def.race}`, 42, 439);

  // Rules text box
  ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
  roundRect(ctx, 28, 470, W - 56, 165, 12);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.18)';
  ctx.stroke();

  // Keyword pills
  let pillX = 42;
  const pillY = 486;
  ctx.font = 'bold 14px system-ui, sans-serif';
  for (const kw of def.keywords || []) {
    const label = kw.replace(/([A-Z])/g, ' $1').toUpperCase().trim();
    const tw = ctx.measureText(label).width + 18;
    ctx.fillStyle = kw === 'shieldTrigger' ? '#f59e0b' : civ.color;
    roundRect(ctx, pillX, pillY, tw, 26, 6);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'left';
    ctx.fillText(label, pillX + 9, pillY + 14);
    pillX += tw + 8;
  }

  // Description text
  ctx.fillStyle = '#e2e8f0';
  ctx.font = '19px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  const textStartY = (def.keywords && def.keywords.length > 0) ? 526 : 490;
  wrapText(ctx, def.text || '', 42, textStartY, W - 84, 26);

  // Bottom Power Badge (for creatures) or Spell Banner
  if (def.type === 'creature') {
    ctx.fillStyle = '#0f172a';
    roundRect(ctx, 28, 646, 180, 48, 12);
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = civ.accent;
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 28px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const powLabel = def.powerAttacker ? `${def.power}+` : `${def.power}`;
    ctx.fillText(powLabel, 118, 671);
  } else {
    ctx.fillStyle = civ.color;
    roundRect(ctx, 28, 646, 150, 46, 12);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 20px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(def.type === 'tamaseed' ? 'TAMASEED' : 'SPELL', 103, 670);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  frontCache.set(cardId, tex);

  // Load scraped official card image (pre-cached /cards/<id>.webp or on-demand /api/card-img/<dataId>)
  const img = new Image();
  let triedProxy = false;
  img.onload = () => {
    ctx.clearRect(0, 0, W, H);
    ctx.save();
    roundRect(ctx, 0, 0, W, H, 22);
    ctx.clip();
    ctx.drawImage(img, 0, 0, W, H);
    ctx.restore();
    tex.needsUpdate = true;
  };
  img.onerror = () => {
    if (!triedProxy && def.dataId) {
      triedProxy = true;
      img.src = `/api/card-img/${def.dataId}`;
    }
  };
  img.src = def.id.startsWith('dm_') && def.dataId ? `/api/card-img/${def.dataId}` : `/cards/${cardId}.webp`;

  return tex;
}

export function getCardBackTexture() {
  if (backTextureCache) return backTextureCache;
  const W = 512;
  const H = 720;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  // Deep cosmic background
  const bg = ctx.createRadialGradient(W / 2, H / 2, 20, W / 2, H / 2, W * 0.75);
  bg.addColorStop(0, '#312e81');
  bg.addColorStop(0.5, '#1e1b4b');
  bg.addColorStop(1, '#09090b');
  ctx.fillStyle = bg;
  roundRect(ctx, 0, 0, W, H, 26);
  ctx.fill();

  // Gold border
  ctx.lineWidth = 10;
  ctx.strokeStyle = '#d97706';
  roundRect(ctx, 14, 14, W - 28, H - 28, 20);
  ctx.stroke();

  // Swirling mana vortex
  const cx = W / 2;
  const cy = H / 2;
  ctx.strokeStyle = 'rgba(251, 191, 36, 0.35)';
  ctx.lineWidth = 3;
  for (let r = 60; r <= 200; r += 35) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  // 5 Civilization orbs
  const orbColors = ['#ef4444', '#3b82f6', '#22c55e', '#eab308', '#a855f7'];
  orbColors.forEach((col, i) => {
    const angle = (i * Math.PI * 2) / 5 - Math.PI / 2;
    const ox = cx + Math.cos(angle) * 145;
    const oy = cy + Math.sin(angle) * 145;
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(ox, oy, 24, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#fef3c7';
    ctx.stroke();
  });

  // Center Kaijudo / Duel emblem
  ctx.fillStyle = '#f59e0b';
  ctx.beginPath();
  ctx.moveTo(cx, cy - 55);
  ctx.lineTo(cx + 45, cy);
  ctx.lineTo(cx, cy + 55);
  ctx.lineTo(cx - 45, cy);
  ctx.closePath();
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();

  ctx.fillStyle = '#fef3c7';
  ctx.font = 'bold 26px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('KAIJUDO', cx, 90);
  ctx.fillText('DUEL MASTERS', cx, H - 75);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  backTextureCache = tex;

  // Load user-provided card back image
  const img = new Image();
  img.onload = () => {
    ctx.clearRect(0, 0, W, H);
    ctx.save();
    roundRect(ctx, 0, 0, W, H, 22);
    ctx.clip();
    ctx.drawImage(img, 0, 0, W, H);
    ctx.restore();
    tex.needsUpdate = true;
  };
  img.src = '/cards/card-back.jpg';

  return tex;
}

let battlefieldTextureCache = null;

export function getBattlefieldTexture() {
  if (battlefieldTextureCache) return battlefieldTextureCache;

  const W = 1024;
  const H = 912;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  // Deep obsidian/cosmic slate radial base
  const bg = ctx.createRadialGradient(W / 2, H / 2, 80, W / 2, H / 2, W * 0.72);
  bg.addColorStop(0, '#162038');
  bg.addColorStop(0.45, '#0d1424');
  bg.addColorStop(1, '#050811');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Subtle matte playmat grain
  for (let i = 0; i < 1800; i++) {
    const gx = (i * 7919) % W;
    const gy = (i * 6271) % H;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.015)' : 'rgba(0,0,0,0.04)';
    ctx.fillRect(gx, gy, 3, 3);
  }

  // Subtle tactical grid lines
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.045)';
  ctx.lineWidth = 2;
  const step = 96;
  for (let x = 0; x <= W; x += step) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, H);
    ctx.stroke();
  }
  for (let y = 0; y <= H; y += step) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
    ctx.stroke();
  }

  // Center Kaijudo Summoning Circle
  const cx = W / 2;
  const cy = H / 2;
  ctx.save();
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.14)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(cx, cy, 260, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(245, 158, 11, 0.12)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, 220, 0, Math.PI * 2);
  ctx.stroke();

  // 5 Civilization faint mana nodes around center
  const civCols = ['#ef4444', '#3b82f6', '#22c55e', '#eab308', '#a855f7'];
  civCols.forEach((col, i) => {
    const a = (i * Math.PI * 2) / 5 - Math.PI / 2;
    const nx = cx + Math.cos(a) * 240;
    const ny = cy + Math.sin(a) * 240;
    ctx.fillStyle = col;
    ctx.globalAlpha = 0.22;
    ctx.beginPath();
    ctx.arc(nx, ny, 22, 0, Math.PI * 2);
    ctx.fill();
  });
  ctx.restore();

  // Outer playmat border
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.25)';
  ctx.lineWidth = 8;
  ctx.strokeRect(24, 24, W - 48, H - 48);

  ctx.strokeStyle = 'rgba(245, 158, 11, 0.18)';
  ctx.lineWidth = 3;
  ctx.strokeRect(40, 40, W - 80, H - 80);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  battlefieldTextureCache = tex;
  return tex;
}
