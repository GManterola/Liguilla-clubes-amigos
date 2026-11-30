#!/usr/bin/env node
/**
 * biwenger-fetch.js — Lee de Biwenger los datos de la liga y los guarda en
 * data/biwenger/ultima.json. Lo ejecuta GitHub Actions (.github/workflows/biwenger.yml)
 * con el secreto BIWENGER_TOKEN.
 *
 * IMPORTANTE: el repo y los registros de Actions son PÚBLICOS. Solo se guarda y se
 * imprime información de la liga (equipos, puntos, jornadas, fechas). Nada de la cuenta.
 */
const https = require('https');
const fs = require('fs');
const path = require('path');

const TOKEN = process.env.BIWENGER_TOKEN;
const LEAGUE = process.env.BIWENGER_LEAGUE || '1699656';
const USER = process.env.BIWENGER_USER || '10477021';
if (!TOKEN) { console.error('❌ Falta el secreto BIWENGER_TOKEN'); process.exit(1); }

function get(host, p, auth = true, version = '632') {
  return new Promise((resolve) => {
    const headers = { 'Accept': 'application/json', 'x-lang': 'es', ...(version ? { 'x-version': version } : {}),
      'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/120 Safari/537.36' };
    if (auth) Object.assign(headers, { 'Authorization': `Bearer ${TOKEN}`, 'x-league': LEAGUE, 'x-user': USER });
    https.get({ host, path: p, headers }, res => {
      let d = ''; res.on('data', c => d += c);
      res.on('end', () => { let json = null; try { json = JSON.parse(d); } catch (_) {}
        resolve({ http: res.statusCode, json }); });
    }).on('error', e => resolve({ http: 0, error: e.message }));
  });
}

// Estructura sin valores (para adaptar el lector sin exponer datos)
function shape(v, depth = 0) {
  if (depth > 6) return '…';
  if (Array.isArray(v)) return v.length ? [shape(v[0], depth + 1), `×${v.length}`] : [];
  if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).slice(0, 40).map(k => [k, shape(v[k], depth + 1)]));
  return typeof v;
}

const pick = (o, keys) => o ? Object.fromEntries(keys.filter(k => o[k] !== undefined).map(k => [k, o[k]])) : null;
const teamRow = s => ({ ...pick(s, ['id', 'name', 'points', 'position', 'teamValue', 'teamValueInc']),
  ...(s.lineup ? { roundPoints: s.lineup.points, lineupDate: s.lineup.date, lineupCount: s.lineup.count } : {}) });

(async () => {
  const out = { fetchedAt: new Date().toISOString(), league: LEAGUE, calls: {} };

  // 1. Jornada en curso de la liga (la que usaba el script antiguo)
  const r1 = await get('biwenger.as.com', '/api/v2/rounds/league');
  out.calls.roundsLeague = { http: r1.http, status: r1.json?.status, shape: shape(r1.json?.data) };
  const d1 = r1.json?.data;
  if (d1) {
    out.round = pick(d1.round, ['id', 'name', 'short', 'status', 'start', 'end']);
    const st = d1.league?.standings || d1.standings || [];
    out.roundStandings = st.map(teamRow);
  }

  // 2. Liga: clasificación y, si existen, enfrentamientos
  const r2 = await get('biwenger.as.com', `/api/v2/league/${LEAGUE}?fields=*,standings,group,settings`);
  out.calls.league = { http: r2.http, status: r2.json?.status, shape: shape(r2.json?.data) };
  const d2 = r2.json?.data;
  if (d2) {
    out.leagueInfo = pick(d2, ['id', 'name', 'type', 'mode', 'competition', 'scoreID']);
    out.leagueStandings = (d2.standings || []).map(teamRow);
  }

  // 3. Calendario de LaLiga (público)
  const r3 = await get('cf.biwenger.com', '/api/v2/competitions/la-liga/data?lang=es&score=5', false);
  out.calls.competition = { http: r3.http, status: r3.json?.status, shape: shape(r3.json?.data) };
  const season = r3.json?.data?.season;
  if (season) {
    out.season = pick(season, ['id', 'name']);
    out.calendar = (season.rounds || []).map(r => ({
      ...pick(r, ['id', 'name', 'short', 'status', 'start', 'end']),
      games: (r.games || []).map(g => ({ date: g.date, status: g.status,
        home: g.home?.name || g.home?.team?.name, away: g.away?.name || g.away?.team?.name,
        homeScore: g.home?.score, awayScore: g.away?.score })),
    }));
  }

  // 4. Puntos de la liga en rondas concretas (las últimas disputadas) y fechas de partidos
  const ids = (out.calendar || []).map(r => r.id);
  const curIdx = out.round ? ids.indexOf(out.round.id) : -1;
  const near = curIdx >= 0 ? ids.slice(Math.max(0, curIdx - 2), curIdx + 3) : [];
  out.rounds = {};
  for (const id of near) {
    const rl = await get('biwenger.as.com', `/api/v2/rounds/league/${id}`);
    const rd = await get('cf.biwenger.com', `/api/v2/rounds/la-liga/${id}?lang=es&score=5`, false);
    const dl = rl.json?.data, dd = rd.json?.data;
    out.rounds[id] = {
      leagueHttp: rl.http, leagueShape: id === out.round?.id ? shape(dl) : undefined,
      round: pick(dl?.round, ['id', 'name', 'short', 'status', 'start', 'end']),
      standings: (dl?.league?.standings || []).map(teamRow),
      lineups: (dl?.league?.standings || []).map(s => ({ name: s.name, players: s.lineup?.players || [] })),
      gamesHttp: rd.http, gamesShape: id === ids[curIdx + 1] ? shape(dd) : undefined,
      info: pick(dd, ['id', 'name', 'short', 'status', 'start', 'end']),
      games: (dd?.games || []).map(g => ({ date: g.date, status: g.status,
        home: g.home?.name, away: g.away?.name, homeScore: g.home?.score, awayScore: g.away?.score })),
    };
  }

  // 5. Jornada en curso: alineaciones (ids de jugadores), bonus de la liga y puntos de cada
  //    jugador por partido, para poder estimar los puntos antes de que Biwenger cierre la ronda.
  if (out.round && d1) {
    out.live = { round: out.round.id, settings: d1.league?.settings || null,
      lineups: (d1.league?.standings || []).map(s => ({ name: s.name, type: s.lineup?.type, players: s.lineup?.players || [], count: s.lineup?.count })) };
    const rd = await get('cf.biwenger.com', `/api/v2/rounds/la-liga/${out.round.id}?lang=es&score=5`, false);
    const games = rd.json?.data?.games || [];
    out.live.roundShape = shape(rd.json?.data);
    // Puntos de cada jugador en la jornada, si vienen dentro de los partidos
    out.live.roundPlayerPoints = {};
    const grab = (arr) => (arr || []).forEach(r => { const id = r.player?.id ?? r.id; const pts = r.points ?? r.score;
      if (id != null && (typeof pts === 'number' || pts === null)) out.live.roundPlayerPoints[id] = pts; });
    games.forEach(g => { grab(g.home?.reports); grab(g.away?.reports); grab(g.reports); grab(g.home?.players); grab(g.away?.players); });
    out.live.playerPoints = {}; out.live.games = [];
    for (const g of games) {
      const gd = await get('cf.biwenger.com', `/api/v2/games/la-liga/${g.id}?lang=es&score=5`, false);
      const data = gd.json?.data;
      if (!out.live.gameShape && data) out.live.gameShape = shape(data);
      out.live.games.push({ id: g.id, http: gd.http, status: g.status });
      // Busca puntuaciones de jugadores en las estructuras habituales
      const collect = (arr) => (arr || []).forEach(r => {
        const id = r.player?.id ?? r.id ?? r.playerID; const pts = r.points ?? r.score ?? r.rawStats?.points;
        if (id != null && typeof pts === 'number') out.live.playerPoints[id] = pts;
      });
      if (data) { collect(data.home?.reports); collect(data.away?.reports); collect(data.reports);
        if (data.reports && !Array.isArray(data.reports)) Object.entries(data.reports).forEach(([id, r]) => { if (typeof r?.points === 'number') out.live.playerPoints[id] = r.points; }); }
    }
  }

  // 5d. Tablón de la liga: fichajes y cláusulas (actividad que ven todos los miembros)
  // Se recorre el tablón entero (páginas de 100) para tener el historial de la temporada
  let items = [], rb = { http: 0 };
  for (let off = 0; off < 3000; off += 100) {
    rb = await get('biwenger.as.com', `/api/v2/league/${LEAGUE}/board?offset=${off}&limit=100`);
    const page = Array.isArray(rb.json?.data) ? rb.json.data : (rb.json?.data?.board || []);
    items = items.concat(page);
    if (page.length < 100) break;
  }
  out.board = { http: rb.http, shape: shape(items[0]), types: [...new Set(items.map(x => x.type))],
    entries: items.filter(x => /transfer|clause|market|exchange|loan/i.test(x.type || ''))
      .map(x => ({ type: x.type, date: x.date,
        content: (Array.isArray(x.content) ? x.content : [x.content]).filter(Boolean).map(c => ({
          type: c.type, player: c.player?.id ?? c.player, playerName: c.player?.name,
          from: c.from?.name ?? null, to: c.to?.name ?? null, amount: c.amount ?? c.price ?? null })) })) };

  // 6. Datos públicos de los jugadores alineados (puntos de las últimas 5 jornadas)
  const allPlayers = r3.json?.data?.players || {};
  const pids = new Set();
  Object.values(out.rounds || {}).forEach(r => (r.lineups || []).forEach(l => l.players.forEach(id => pids.add(String(id)))));
  (out.live?.lineups || []).forEach(l => l.players.forEach(id => pids.add(String(id))));
  (out.board?.entries || []).forEach(e => e.content.forEach(c => { if (c.player != null) pids.add(String(c.player)); }));
  out.players = {};
  pids.forEach(id => { const p = allPlayers[id]; if (p) out.players[id] = pick(p, ['id', 'name', 'teamID', 'position', 'status', 'fitness', 'points', 'price', 'priceIncrement', 'playedHome', 'playedAway', 'pointsHome', 'pointsAway', 'pointsLastSeason']); });

  // 7. Catálogo público de jugadores baratos (≤ 1,5 M€) y equipos de LaLiga, para recomendaciones de mercado
  out.teams = Object.fromEntries(Object.values(r3.json?.data?.teams || {}).map(t => [t.id, t.name]));
  out.catalog = Object.values(allPlayers).filter(p => p.price && p.price <= 1500000)
    .map(p => pick(p, ['id', 'name', 'teamID', 'position', 'status', 'fitness', 'points', 'price', 'priceIncrement', 'playedHome', 'playedAway']));

  const dir = path.resolve(__dirname, '../data/biwenger');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'ultima.json'), JSON.stringify(out, null, 2) + '\n');

  console.log(`rounds/league: HTTP ${r1.http} · league: HTTP ${r2.http} · calendario: HTTP ${r3.http}`);
  if (out.round) console.log(`Jornada en curso: ${out.round.name || out.round.id}`);
  if (out.roundStandings) console.log(`Equipos leídos: ${out.roundStandings.length}`);
  if (r1.http === 401 || r2.http === 401) { console.error('❌ Biwenger rechaza el token (401): hay que renovarlo'); process.exit(1); }
})();
