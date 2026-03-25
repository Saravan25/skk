// netlify/functions/game.mjs
// Handles all game actions via POST
// Uses Netlify Blobs for shared state

import { getStore } from "@netlify/blobs";

const ROLES = [
  { name: "Raja",   emoji: "👑", pts: 1000 },
  { name: "Rani",   emoji: "👸", pts: 800  },
  { name: "Mantri", emoji: "🤵", pts: 600  },
  { name: "Police", emoji: "👮", pts: 400  },
  { name: "Thief",  emoji: "🦹", pts: 0    },
];

function shuffle(arr, seed) {
  const a = [...arr];
  let s = (seed || Math.floor(Math.random() * 1e9)) >>> 0;
  for (let i = a.length - 1; i > 0; i--) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    const j = s % (i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function dealRoles(players, seed) {
  const names   = players.map(p => p.name);
  const shuffled = shuffle(names, seed);
  const assignments = {};
  shuffled.forEach((name, i) => { assignments[name] = i % ROLES.length; });
  return assignments;
}

function cors(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
    },
  });
}

export default async function handler(req) {
  if (req.method === "OPTIONS") return cors({});
  if (req.method !== "POST") return cors({ error: "POST only" }, 405);

  const store = getStore("raja-rani");
  let body;
  try { body = await req.json(); } catch { return cors({ error: "Bad JSON" }, 400); }

  const { action, roomCode } = body;
  if (!roomCode) return cors({ error: "No roomCode" }, 400);

  // ── GET current room state ──
  let room = null;
  try {
    const raw = await store.get(roomCode, { type: "json" });
    room = raw || null;
  } catch { room = null; }

  // ── CREATE ROOM ──────────────────────────────────────────────────
  if (action === "create") {
    if (room) return cors({ error: "Room already exists" });
    const { hostName, maxPlayers, totalRounds } = body;
    if (!hostName) return cors({ error: "No host name" }, 400);
    const newRoom = {
      roomCode,
      host: hostName,
      maxPlayers: Math.max(5, Math.min(20, parseInt(maxPlayers) || 5)),
      totalRounds: Math.max(1, Math.min(20, parseInt(totalRounds) || 5)),
      players: [{ name: hostName, score: 0, ready: false }],
      phase: "lobby",
      round: 0,
      roundSeed: 0,
      assignments: {},
      police: null,
      thief: null,
      guess: null,
      roundResult: null,
      lobbyDeadline: Date.now() + 90000,
      updatedAt: Date.now(),
    };
    await store.setJSON(roomCode, newRoom);
    return cors({ ok: true, room: sanitize(newRoom, hostName) });
  }

  if (!room) return cors({ error: "Room not found" }, 404);

  // ── JOIN ─────────────────────────────────────────────────────────
  if (action === "join") {
    const { playerName } = body;
    if (!playerName) return cors({ error: "No name" }, 400);
    if (room.phase !== "lobby") return cors({ error: "Game already started" }, 400);
    if (room.players.find(p => p.name === playerName)) return cors({ error: "Name taken" }, 400);
    if (room.players.length >= room.maxPlayers) return cors({ error: "Room full" }, 400);
    room.players.push({ name: playerName, score: 0, ready: false });
    room.updatedAt = Date.now();
    await store.setJSON(roomCode, room);
    return cors({ ok: true, room: sanitize(room, playerName) });
  }

  // ── START ────────────────────────────────────────────────────────
  if (action === "start") {
    const { playerName } = body;
    if (playerName !== room.host) return cors({ error: "Not host" }, 403);
    if (room.players.length < 5) return cors({ error: "Need 5+ players" }, 400);
    room = beginRound(room);
    await store.setJSON(roomCode, room);
    return cors({ ok: true, room: sanitize(room, playerName) });
  }

  // ── READY ────────────────────────────────────────────────────────
  if (action === "ready") {
    const { playerName } = body;
    const p = room.players.find(x => x.name === playerName);
    if (p) p.ready = true;
    if (room.players.every(x => x.ready)) room.phase = "play";
    room.updatedAt = Date.now();
    await store.setJSON(roomCode, room);
    return cors({ ok: true, room: sanitize(room, playerName) });
  }

  // ── GUESS ────────────────────────────────────────────────────────
  if (action === "guess") {
    const { playerName, target } = body;
    if (playerName !== room.police) return cors({ error: "Not police" }, 403);
    if (room.guess) return cors({ error: "Already guessed" }, 400);
    if (!room.players.find(p => p.name === target)) return cors({ error: "Invalid target" }, 400);

    const correct = target === room.thief;
    room.guess = { by: playerName, target };

    room.players.forEach(p => {
      const role = ROLES[room.assignments[p.name]];
      if (role.name === "Police")      p.score += correct ? role.pts : 0;
      else if (role.name === "Thief")  p.score += correct ? 0 : 400;
      else                             p.score += role.pts;
    });

    room.roundResult = {
      correct,
      guesser: room.police,
      guessed: target,
      thief: room.thief,
    };
    room.updatedAt = Date.now();
    await store.setJSON(roomCode, room);
    return cors({ ok: true, room: sanitize(room, playerName) });
  }

  // ── NEXT ROUND / FINAL ───────────────────────────────────────────
  if (action === "next") {
    const { playerName } = body;
    if (playerName !== room.host) return cors({ error: "Not host" }, 403);
    if (room.round >= room.totalRounds) {
      room.phase = "final";
      room.updatedAt = Date.now();
      await store.setJSON(roomCode, room);
    } else {
      room = beginRound(room);
      await store.setJSON(roomCode, room);
    }
    return cors({ ok: true, room: sanitize(room, playerName) });
  }

  // ── POLL (get current state) ─────────────────────────────────────
  if (action === "poll") {
    const { playerName } = body;

    // Auto-start if lobby timer expired
    if (room.phase === "lobby" && room.lobbyDeadline && Date.now() > room.lobbyDeadline) {
      if (room.players.length >= 5) {
        room = beginRound(room);
        await store.setJSON(roomCode, room);
      } else {
        room.lobbyDeadline = Date.now() + 30000;
        room.updatedAt = Date.now();
        await store.setJSON(roomCode, room);
      }
    }

    return cors({ ok: true, room: sanitize(room, playerName) });
  }

  return cors({ error: "Unknown action" }, 400);
}

// ── HELPERS ──────────────────────────────────────────────────────────
function beginRound(room) {
  room.round += 1;
  room.phase  = "reveal";
  room.roundSeed = Math.floor(Math.random() * 1e9);
  room.guess  = null;
  room.roundResult = null;
  room.players.forEach(p => { p.ready = false; });
  room.assignments = dealRoles(room.players, room.roundSeed);
  room.police = Object.entries(room.assignments).find(([, v]) => ROLES[v].name === "Police")?.[0];
  room.thief  = Object.entries(room.assignments).find(([, v]) => ROLES[v].name === "Thief")?.[0];
  room.updatedAt = Date.now();
  return room;
}

function sanitize(room, myName) {
  // Only expose myName's role — keep others secret
  const myRoleIdx = room.assignments?.[myName];
  const myRole = myRoleIdx !== undefined ? ROLES[myRoleIdx] : null;

  const players = room.players.map(p => {
    const entry = {
      name:    p.name,
      score:   p.score,
      ready:   p.ready,
      isHost:  p.name === room.host,
    };
    // Reveal all roles only after round result
    if (room.roundResult && room.assignments?.[p.name] !== undefined) {
      entry.role = ROLES[room.assignments[p.name]];
    }
    return entry;
  });

  return {
    roomCode:     room.roomCode,
    host:         room.host,
    maxPlayers:   room.maxPlayers,
    totalRounds:  room.totalRounds,
    players,
    phase:        room.phase,
    round:        room.round,
    police:       room.police,
    myName,
    myRole,
    guess:        room.guess,
    roundResult:  room.roundResult,
    lobbyDeadline: room.lobbyDeadline,
    isPolice:     myName === room.police,
    updatedAt:    room.updatedAt,
  };
}
