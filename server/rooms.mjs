/**
 * Two-player rooms.
 *
 * The server is a trusted relay, which is the whole point: it accepts each
 * side's allocation and **holds it** until both have arrived, then broadcasts
 * the pair. Neither client can learn the other's numbers while it can still
 * change its own — the only thing a waiting player is told is *that* their
 * opponent has committed, never what to.
 *
 * It deliberately does not resolve rounds. `resolveRound` is pure, so both
 * clients computing it from the same pair of allocations cannot disagree.
 *
 * Transport is SSE down (one long-lived GET per player) and POST up. That
 * needs no dependencies and no framing code, and a game of one decision per
 * round does not need anything faster.
 */
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { isValidAllocation } from '../src/rules.js';

/** No O/0/I/1 — codes get read out loud. */
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 4;
const MAX_BODY_BYTES = 4096;
const MAX_NAME_LENGTH = 12;
const HEARTBEAT_MS = 25_000;
const EMPTY_ROOM_TTL_MS = 10 * 60_000;
const ROOM_MAX_AGE_MS = 6 * 60 * 60_000;
const MAX_ROOMS = 500;

/** @type {Map<string, Room>} */
const rooms = new Map();

/* -------------------------------------------------------------- room model */

function createRoom() {
  if (rooms.size >= MAX_ROOMS) throw new HttpError(503, 'Too many rooms open');

  let code;
  do {
    code = Array.from(randomBytes(CODE_LENGTH))
      .map((byte) => CODE_ALPHABET[byte % CODE_ALPHABET.length])
      .join('');
  } while (rooms.has(code));

  const room = {
    code,
    createdAt: Date.now(),
    emptySince: Date.now(),
    /** @type {(Player|null)[]} */
    seats: [null, null],
    round: 1,
    /** Held until both are in. This is the fairness mechanism. */
    pending: [null, null],
    /** Completed rounds: { round, allocations: [seat0, seat1] }. */
    history: [],
    acks: { next: [false, false], rematch: [false, false] },
  };
  rooms.set(code, room);
  return room;
}

function addPlayer(room, name) {
  const seat = room.seats.findIndex((player) => player === null);
  if (seat === -1) throw new HttpError(409, 'That room is full');

  const player = {
    id: randomBytes(8).toString('hex'),
    token: randomBytes(24).toString('hex'),
    name: cleanName(name, seat),
    seat,
    stream: null,
  };
  room.seats[seat] = player;
  room.emptySince = null;
  return player;
}

function cleanName(value, seat) {
  const text = String(value ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_NAME_LENGTH);
  return text || `Player ${seat + 1}`;
}

function authenticate(room, token) {
  const supplied = Buffer.from(String(token ?? ''));
  for (const player of room.seats) {
    if (!player) continue;
    const expected = Buffer.from(player.token);
    if (supplied.length === expected.length && timingSafeEqual(supplied, expected)) {
      return player;
    }
  }
  throw new HttpError(403, 'Not a player in this room');
}

function getRoom(code) {
  const room = rooms.get(String(code ?? '').toUpperCase());
  if (!room) throw new HttpError(404, 'No such room');
  return room;
}

const opponentOf = (room, player) => room.seats[1 - player.seat];

/* ------------------------------------------------------------------ events */

function send(player, type, data) {
  if (!player?.stream || player.stream.writableEnded) return;
  player.stream.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`);
}

function broadcast(room, type, data) {
  for (const player of room.seats) send(player, type, data);
}

/** What each player is told about the room, from their own side of it. */
function roomStateFor(room, player) {
  const opponent = opponentOf(room, player);
  return {
    code: room.code,
    seat: player.seat,
    name: player.name,
    round: room.round,
    opponent: opponent && {
      name: opponent.name,
      connected: Boolean(opponent.stream),
    },
    // Rounds already revealed to both sides.
    history: room.history.map((entry) => ({
      round: entry.round,
      mine: entry.allocations[player.seat],
      theirs: entry.allocations[1 - player.seat],
    })),
    // Only ever this player's own pending allocation, so a reconnecting client
    // can restore what it already committed this round.
    mine: room.pending[player.seat],
    opponentLocked: room.pending[1 - player.seat] !== null,
    awaitingNext: room.acks.next[player.seat],
    awaitingRematch: room.acks.rematch[player.seat],
  };
}

/* ---------------------------------------------------------------- handlers */

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function readJson(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new HttpError(413, 'Body too large');
    chunks.push(chunk);
  }
  if (chunks.length === 0) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new HttpError(400, 'Malformed JSON');
  }
}

function json(response, status, body) {
  const payload = JSON.stringify(body);
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  response.end(payload);
}

function openStream(room, player, request, response) {
  // A second stream for the same seat (refresh, flaky connection) replaces the
  // first rather than being refused.
  if (player.stream && !player.stream.writableEnded) player.stream.end();

  response.writeHead(200, {
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-cache, no-transform',
    connection: 'keep-alive',
    'x-accel-buffering': 'no',
  });
  response.write('retry: 2000\n\n');
  player.stream = response;
  room.emptySince = null;

  send(player, 'hello', roomStateFor(room, player));
  const opponent = opponentOf(room, player);
  if (opponent) {
    send(opponent, 'opponent', { name: player.name, connected: true });
  }

  const heartbeat = setInterval(() => {
    if (response.writableEnded) return;
    response.write(': ping\n\n');
  }, HEARTBEAT_MS);
  heartbeat.unref?.();

  const close = () => {
    clearInterval(heartbeat);
    if (player.stream === response) {
      player.stream = null;
      if (room.seats.every((seat) => !seat?.stream)) room.emptySince = Date.now();
      const other = opponentOf(room, player);
      if (other) send(other, 'opponent', { name: player.name, connected: false });
    }
  };
  request.on('close', close);
  response.on('close', close);
}

function submitAllocation(room, player, body) {
  const { round, allocation } = body;

  if (round !== room.round) {
    throw new HttpError(409, `Round ${round} is not the round in play (${room.round})`);
  }
  if (!Array.isArray(allocation) || !isValidAllocation(allocation)) {
    throw new HttpError(400, 'Invalid allocation');
  }
  if (room.pending[player.seat] !== null) {
    throw new HttpError(409, 'Already committed this round');
  }
  if (!opponentOf(room, player)) {
    throw new HttpError(409, 'No opponent in the room');
  }

  room.pending[player.seat] = allocation.map(Number);

  const opponent = opponentOf(room, player);
  if (room.pending[1 - player.seat] === null) {
    // The opponent learns only that a commitment exists.
    send(opponent, 'locked', { seat: player.seat, name: player.name });
    return { status: 'waiting' };
  }

  const allocations = [room.pending[0], room.pending[1]];
  room.history.push({ round: room.round, allocations });
  room.pending = [null, null];
  room.acks.next = [false, false];

  for (const seated of room.seats) {
    send(seated, 'reveal', {
      round: room.round,
      mine: allocations[seated.seat],
      theirs: allocations[1 - seated.seat],
    });
  }
  return { status: 'revealed' };
}

/** Both sides must ask before the round advances, so nobody is rushed. */
function acknowledge(room, player, kind) {
  room.acks[kind][player.seat] = true;
  const opponent = opponentOf(room, player);

  if (!opponent || !room.acks[kind][1 - player.seat]) {
    if (opponent) send(opponent, `${kind}-requested`, { name: player.name });
    return { status: 'waiting' };
  }

  room.acks[kind] = [false, false];
  room.pending = [null, null];

  if (kind === 'next') {
    room.round += 1;
    broadcast(room, 'round', { round: room.round });
  } else {
    room.round = 1;
    room.history = [];
    broadcast(room, 'rematch', { round: room.round });
  }
  return { status: 'started' };
}

function leave(room, player) {
  const opponent = opponentOf(room, player);
  send(player, 'closed', { reason: 'You left the room' });
  if (player.stream && !player.stream.writableEnded) player.stream.end();
  room.seats[player.seat] = null;
  room.pending[player.seat] = null;
  room.acks.next[player.seat] = false;
  room.acks.rematch[player.seat] = false;

  if (opponent) send(opponent, 'opponent', { name: player.name, connected: false, left: true });
  if (room.seats.every((seat) => seat === null)) rooms.delete(room.code);
  else room.emptySince = room.seats.some((seat) => seat?.stream) ? null : Date.now();
}

/* ------------------------------------------------------------------ router */

/**
 * @returns {Promise<boolean>} true when the request was an API request and has
 *   been answered.
 */
export async function handleApi(request, response, url) {
  if (!url.pathname.startsWith('/api/')) return false;

  try {
    const segments = url.pathname.split('/').filter(Boolean); // ['api','rooms',...]
    const [, resource, code, action] = segments;

    if (resource !== 'rooms') throw new HttpError(404, 'Unknown endpoint');

    if (!code) {
      if (request.method !== 'POST') throw new HttpError(405, 'Use POST');
      const body = await readJson(request);
      const room = createRoom();
      const player = addPlayer(room, body.name);
      json(response, 201, {
        code: room.code,
        token: player.token,
        seat: player.seat,
        name: player.name,
      });
      return true;
    }

    const room = getRoom(code);

    if (action === 'join') {
      if (request.method !== 'POST') throw new HttpError(405, 'Use POST');
      const body = await readJson(request);
      const player = addPlayer(room, body.name);
      json(response, 200, {
        code: room.code,
        token: player.token,
        seat: player.seat,
        name: player.name,
      });
      return true;
    }

    if (action === 'events') {
      if (request.method !== 'GET') throw new HttpError(405, 'Use GET');
      const player = authenticate(room, url.searchParams.get('token'));
      openStream(room, player, request, response);
      return true;
    }

    if (request.method !== 'POST') throw new HttpError(405, 'Use POST');
    const body = await readJson(request);
    const player = authenticate(room, body.token);

    switch (action) {
      case 'allocate':
        json(response, 200, submitAllocation(room, player, body));
        return true;
      case 'next':
        json(response, 200, acknowledge(room, player, 'next'));
        return true;
      case 'rematch':
        json(response, 200, acknowledge(room, player, 'rematch'));
        return true;
      case 'leave':
        leave(room, player);
        json(response, 200, { status: 'left' });
        return true;
      default:
        throw new HttpError(404, 'Unknown endpoint');
    }
  } catch (error) {
    const status = error instanceof HttpError ? error.status : 500;
    if (status === 500) console.error(error);
    if (!response.headersSent) {
      json(response, status, { error: status === 500 ? 'Server error' : error.message });
    } else {
      response.end();
    }
    return true;
  }
}

/** Rooms nobody has been connected to for a while are dropped. */
export function startRoomReaper(interval = 60_000) {
  const timer = setInterval(() => {
    const now = Date.now();
    for (const [code, room] of rooms) {
      const stale = room.emptySince !== null && now - room.emptySince > EMPTY_ROOM_TTL_MS;
      if (stale || now - room.createdAt > ROOM_MAX_AGE_MS) {
        for (const player of room.seats) {
          if (player?.stream && !player.stream.writableEnded) player.stream.end();
        }
        rooms.delete(code);
      }
    }
  }, interval);
  timer.unref?.();
  return timer;
}

/** Test seam. */
export const _rooms = rooms;
