#!/usr/bin/env node
/**
 * clasificacion.js — Imagen vertical (1080×1350, para WhatsApp) con la clasificación completa:
 * puesto, escudo, puntos, V-E-D, puntos fantasy acumulados y racha de las 5 últimas.
 *
 * Uso:  node scripts/clasificacion.js <salida.png> [subtítulo]
 * Requiere Playwright con Chromium. No modifica el repo.
 */
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const [OUT, SUB] = process.argv.slice(2);
if (!OUT) { console.error('Uso: node scripts/clasificacion.js <salida.png> [subtítulo]'); process.exit(1); }

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1080, height: 1350 } });
  await page.goto('file://' + path.join(ROOT, 'index.html'));
  await page.waitForFunction(() => document.fonts.ready.then(() => true));

  const info = await page.evaluate(({ SUB }) => {
    const table = standingsUpTo(played.length);
    const dot = f => `<i class="${f === 'W' ? 'w' : f === 'L' ? 'l' : 'd'}"></i>`;
    const row = (t, i) => `<div class="cl-r ${i === 0 ? 'lead' : ''} ${i === 15 ? 'last' : ''}">
      <em>${i + 1}</em>${crest(t.name, 40)}<span class="n">${esc(t.name)}</span>
      <span class="ved">${t.pg}-${t.pe}-${t.pp}</span><span class="f">${t.form.slice(-5).map(dot).join('')}</span>
      <span class="j">${t.jor}</span><b>${t.pts}</b></div>`;
    document.body.innerHTML = `
    <div id="cl">
      <div class="glow"></div>
      <div class="cl-brand"><div class="logo">${document.querySelector('.logo').innerHTML}</div>
        <div><b>LIGA CLUBES AMIGOS</b><small>TEMPORADA ${TEMPORADA}</small></div></div>
      <div class="cl-title">CLASIFICACIÓN${SUB ? `<em>${esc(SUB)}</em>` : ''}</div>
      <div class="cl-h"><span></span><span>V-E-D</span><span>Racha</span><span>Fantasy</span><span>Pts</span></div>
      <div class="cl-list">${table.map(row).join('')}</div>
      <div class="cl-foot">liguilla-clubes-amigos.vercel.app</div>
    </div>`;
    const css = document.createElement('style');
    css.textContent = `
      html,body{margin:0;padding:0;background:var(--bg)}
      #cl{position:relative;width:1080px;height:1350px;box-sizing:border-box;padding:48px 56px 40px;overflow:hidden;
        display:grid;grid-template-rows:auto auto auto 1fr auto;gap:14px;background:var(--bg);color:var(--ink);font-family:var(--font-body)}
      #cl .glow{position:absolute;width:1000px;height:1000px;border-radius:50%;top:-520px;right:-380px;background:radial-gradient(circle,rgba(245,200,66,.17),transparent 62%)}
      #cl::after{content:"";position:absolute;left:0;right:0;bottom:0;height:12px;background:var(--accent)}
      .cl-brand{position:relative;display:flex;align-items:center;gap:14px}
      .cl-brand .logo{width:48px;height:48px;border-radius:12px;background:var(--accent);color:var(--accent-ink);display:grid;place-items:center}
      .cl-brand .logo svg{width:26px;height:26px}
      .cl-brand b{display:block;font-family:var(--font-display);font-size:28px;font-weight:800;line-height:1}
      .cl-brand small{display:block;color:var(--muted);font-size:14px;letter-spacing:.14em;font-weight:600;margin-top:4px}
      .cl-title{position:relative;font-family:var(--font-display);font-weight:800;font-size:84px;line-height:.9;color:var(--accent)}
      .cl-title em{font-style:normal;font-size:34px;color:var(--muted);margin-left:18px}
      .cl-h,.cl-r{display:grid;grid-template-columns:44px 44px 1fr 110px 120px 90px 70px;align-items:center;gap:12px}
      .cl-h{padding:0 18px;font-size:14px;font-weight:800;letter-spacing:.12em;color:var(--muted);text-transform:uppercase}
      .cl-h span:first-child{grid-column:1/4}.cl-h span{text-align:center}.cl-h span:last-child{text-align:right}
      .cl-list{position:relative;display:grid;gap:5px;align-content:start}
      .cl-r{background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:5px 18px;font-size:23px;font-weight:600}
      .cl-r em{font-style:normal;font-family:var(--font-display);font-weight:800;font-size:28px;color:var(--muted);text-align:center}
      .cl-r .n{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      .cl-r .ved,.cl-r .j{text-align:center;color:var(--muted);font-size:20px}
      .cl-r .f{display:flex;gap:5px;justify-content:center}.cl-r .f i{width:14px;height:14px;border-radius:4px}
      .cl-r .f i.w{background:var(--win)}.cl-r .f i.l{background:var(--loss)}.cl-r .f i.d{background:var(--accent)}
      .cl-r b{text-align:right;font-family:var(--font-display);font-size:32px;color:var(--accent)}
      .cl-r.lead{border:2px solid var(--accent);background:rgba(245,200,66,.08)}
      .cl-r.last{border:2px solid var(--loss)}.cl-r.last b{color:var(--loss)}
      .cl-foot{position:relative;text-align:right;color:var(--accent);font-weight:700;font-size:20px}`;
    document.head.appendChild(css);
    return { leader: table[0].name, pts: table[0].pts };
  }, { SUB });
  await page.waitForTimeout(300);
  await page.locator('#cl').screenshot({ path: OUT });
  await browser.close();
  console.log(`✅ Clasificación → ${OUT} (líder ${info.leader}, ${info.pts} pts)`);
})().catch(e => { console.error('❌', e.message); process.exit(1); });
