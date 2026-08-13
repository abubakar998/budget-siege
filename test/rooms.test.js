import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';

import { server } from '../serve.mjs';
import { resolveRound } from '../src/rules.js';

let origin;
/** @type {Set<AbortController>} */
const streams = new Set();

before(async () => {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  for (const controller of streams) controller.abort();
  await new Promise((resolve) => server.close(resolve));
});

/* ------------------------------------------------------------------ client */

async function api(path, body) {
  const response = await fetch(`${origin}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body ?? {}),
  });
  return { status: response.status, body: await response.json().catch(() => ({})) };
}

/** A player holding an SSE stream, with a queue so tests can await events. */
class Client {
  #queue = [];
  #waiters = [];

  constructor(identity) {
    Object.assign(this, identity);
  }

  static async create(name) {
    const { body } = await api('/api/rooms', { name });
    return new Client(body);
  }

  static async join(code, name) {
    const { body } = await api(`/api/rooms/${code}/join`, { name });
    return new Client(body);
  }

  async connect() {
    const controller = new AbortController();
    streams.add(controller);
    this.controller = controller;

    const response = await fetch(
      `${origin}/api/rooms/${this.code}/events?token=${this.token}`,
      { signal: controller.signal },
    );
    assert.equal(response.status, 200);
    this.#pump(response);
    return this;
  }

  async #pump(response) {
    const decoder = new TextDecoder();
    let buffer = '';
    try {
      for await (const chunk of response.body) {
        buffer += decoder.decode(chunk, { stream: true });
        let split;
        while ((split = buffer.indexOf('\n\n')) !== -1) {
          const frame = buffer.slice(0, split);
          buffer = buffer.slice(split + 2);
          const type = frame.match(/^event: (.+)$/m)?.[1];
          const data = frame.match(/^data: (.+)$/m)?.[1];
          if (!type || !data) continue;
          const event = { type, data: JSON.parse(data) };
          const waiter = this.#waiters.shift();
          if (waiter) waiter.deliver(event);
          else this.#queue.push(event);
        }
      }
    } catch {
      // Aborted at teardown.
    }
  }

  /** Next event, or reject after `timeout`. */
  next(timeout = 2000) {
    if (this.#queue.length) return Promise.resolve(this.#queue.shift());
    return new Promise((resolve, reject) => {
      const waiter = {};
      const timer = setTimeout(() => {
        // A waiter that gave up must not stay in the queue, or it swallows the
        // next event to arrive.
        const index = this.#waiters.indexOf(waiter);
        if (index !== -1) this.#waiters.splice(index, 1);
        reject(new Error('timed out waiting for an event'));
      }, timeout);
      waiter.deliver = (event) => {
        clearTimeout(timer);
        resolve(event);
      };
      this.#waiters.push(waiter);
    });
  }

  /** The very next event must be `type`. */
  async expect(type) {
    const event = await this.next();
    assert.equal(event.type, type, `expected "${type}", got "${event.type}"`);
    return event.data;
  }

  /** Skip past unrelated events until `type` arrives. */
  async waitFor(type) {
    for (let i = 0; i < 10; i++) {
      const event = await this.next();
      if (event.type === type) return event.data;
    }
    throw new Error(`never received "${type}"`);
  }

  /** Nothing should arrive within the window. */
  async expectSilence(ms = 300) {
    const event = await Promise.race([
      this.next(ms).catch(() => null),
      new Promise((resolve) => setTimeout(() => resolve(null), ms)),
    ]);
    assert.equal(event, null, `expected silence, got ${JSON.stringify(event)}`);
  }

  allocate(round, allocation) {
    return api(`/api/rooms/${this.code}/allocate`, { token: this.token, round, allocation });
  }

  next_(round) {
    return api(`/api/rooms/${this.code}/next`, { token: this.token, round });
  }

  rematch() {
    return api(`/api/rooms/${this.code}/rematch`, { token: this.token });
  }

  leave() {
    return api(`/api/rooms/${this.code}/leave`, { token: this.token });
  }

  disconnect() {
    this.controller?.abort();
    streams.delete(this.controller);
  }
}

/** A connected two-player room, past the greeting events. */
async function pair(names = ['Ada', 'Bram']) {
  const host = await Client.create(names[0]);
  await host.connect();
  await host.expect('hello');

  const guest = await Client.join(host.code, names[1]);
  await guest.connect();
  await guest.expect('hello');
  await host.expect('opponent'); // the guest arriving

  return { host, guest };
}

/* ------------------------------------------------------------------- tests */

test('a room issues a 4-character code and seats two players', async () => {
  const host = await Client.create('Ada');
  assert.match(host.code, /^[A-HJ-NP-Z2-9]{4}$/);
  assert.equal(host.seat, 0);
  assert.equal(host.name, 'Ada');

  const guest = await Client.join(host.code, 'Bram');
  assert.equal(guest.seat, 1);
  assert.notEqual(guest.token, host.token);

  const third = await api(`/api/rooms/${host.code}/join`, { name: 'Cass' });
  assert.equal(third.status, 409, 'a third player must be turned away');
});

test('unknown rooms and bad tokens are refused', async () => {
  assert.equal((await api('/api/rooms/ZZZZ/join', { name: 'x' })).status, 404);

  const host = await Client.create('Ada');
  const bad = await api(`/api/rooms/${host.code}/allocate`, {
    token: 'not-a-token',
    round: 1,
    allocation: [20, 20, 20, 20, 20],
  });
  assert.equal(bad.status, 403);

  const stream = await fetch(`${origin}/api/rooms/${host.code}/events?token=wrong`);
  assert.equal(stream.status, 403);
  await stream.body.cancel();
});

test('the server holds the first allocation until the second arrives', async () => {
  const { host, guest } = await pair();

  const submitted = await host.allocate(1, [26, 26, 26, 22, 0]);
  assert.equal(submitted.status, 200);
  assert.equal(submitted.body.status, 'waiting');

  // The guest is told a commitment exists, and nothing else.
  const locked = await guest.expect('locked');
  assert.deepEqual(Object.keys(locked).sort(), ['name', 'seat']);
  assert.equal(JSON.stringify(locked).includes('26'), false);

  // Neither side sees numbers while the guest can still change their own.
  await guest.expectSilence();
  await host.expectSilence();

  await guest.allocate(1, [25, 25, 25, 25, 0]);

  const hostReveal = await host.expect('reveal');
  const guestReveal = await guest.expect('reveal');
  assert.deepEqual(hostReveal.mine, [26, 26, 26, 22, 0]);
  assert.deepEqual(hostReveal.theirs, [25, 25, 25, 25, 0]);
  assert.deepEqual(guestReveal.mine, hostReveal.theirs);
  assert.deepEqual(guestReveal.theirs, hostReveal.mine);
});

test('both clients resolve the same round identically', async () => {
  const { host, guest } = await pair();
  // Host takes lanes 1–3 by a hair and concedes 4 and 5: 3 lanes, a win.
  await host.allocate(1, [40, 30, 30, 0, 0]);
  await guest.allocate(1, [39, 29, 0, 16, 16]);

  const a = await host.expect('reveal');
  const b = await guest.waitFor('reveal');

  const hostView = resolveRound(a.mine, a.theirs);
  const guestView = resolveRound(b.mine, b.theirs);

  assert.equal(hostView.outcome, 'player');
  assert.equal(guestView.outcome, 'ai', 'the same round, seen from the other seat');
  assert.equal(hostView.playerLanes, guestView.aiLanes);
  assert.equal(hostView.aiLanes, guestView.playerLanes);
});

test('allocations are validated and cannot be replayed', async () => {
  const { host, guest } = await pair();

  assert.equal((await host.allocate(1, [50, 50, 50, 0, 0])).status, 400, 'over budget');
  assert.equal((await host.allocate(1, [20, 20, 20, 20])).status, 400, 'wrong lane count');
  assert.equal((await host.allocate(1, [-5, 20, 20, 20, 20])).status, 400, 'negative lane');
  assert.equal((await host.allocate(2, [20, 20, 20, 20, 20])).status, 409, 'wrong round');

  assert.equal((await host.allocate(1, [20, 20, 20, 20, 20])).status, 200);
  assert.equal(
    (await host.allocate(1, [0, 0, 0, 0, 100])).status,
    409,
    'no changing your mind once committed',
  );
  await guest.expect('locked');
});

test('the round only advances once both players ask', async () => {
  const { host, guest } = await pair();
  await host.allocate(1, [30, 30, 20, 20, 0]);
  await guest.allocate(1, [25, 25, 25, 25, 0]);
  await host.expect('reveal');
  await guest.waitFor('reveal');

  assert.equal((await host.next_(1)).body.status, 'waiting');
  await guest.expect('next-requested');
  await host.expectSilence();

  assert.equal((await guest.next_(1)).body.status, 'started');
  assert.deepEqual(await host.expect('round'), { round: 2 });
  assert.deepEqual(await guest.waitFor('round'), { round: 2 });

  // Round 1 allocations are no longer accepted.
  assert.equal((await host.allocate(1, [20, 20, 20, 20, 20])).status, 409);
  assert.equal((await host.allocate(2, [20, 20, 20, 20, 20])).status, 200);
});

test('a reconnecting player is given the round log and their own pending move', async () => {
  const { host, guest } = await pair();

  await host.allocate(1, [30, 30, 20, 20, 0]);
  await guest.allocate(1, [25, 25, 25, 25, 0]);
  await host.expect('reveal');
  await guest.waitFor('reveal');
  await host.next_(1);
  await guest.next_(1);
  await host.expect('round');
  await guest.waitFor('round');

  await host.allocate(2, [50, 0, 25, 25, 0]);


  // The host's browser refreshes: same token, new stream.
  host.disconnect();
  const rejoined = new Client({ code: host.code, token: host.token, seat: host.seat });
  await rejoined.connect();
  const hello = await rejoined.expect('hello');

  assert.equal(hello.round, 2);
  assert.equal(hello.history.length, 1, 'the completed round is replayable');
  assert.deepEqual(hello.history[0].mine, [30, 30, 20, 20, 0]);
  assert.deepEqual(hello.history[0].theirs, [25, 25, 25, 25, 0]);
  assert.deepEqual(hello.mine, [50, 0, 25, 25, 0], 'its own pending allocation comes back');
  assert.equal(hello.opponentLocked, false);
  rejoined.disconnect();
});

test('a reconnecting player is never handed the opponent pending allocation', async () => {
  const { host, guest } = await pair();
  await guest.allocate(1, [60, 10, 10, 10, 10]);
  await host.expect('locked');

  host.disconnect();
  const rejoined = new Client({ code: host.code, token: host.token, seat: host.seat });
  await rejoined.connect();
  const hello = await rejoined.expect('hello');

  assert.equal(hello.mine, null, 'the host has not committed');
  assert.equal(hello.opponentLocked, true, 'only the fact of it');
  assert.equal(JSON.stringify(hello).includes('60'), false, 'never the numbers');
  rejoined.disconnect();
});

test('a disconnect is announced, and leaving frees the seat', async () => {
  const { host, guest } = await pair();

  guest.disconnect();
  const dropped = await host.expect('opponent');
  assert.equal(dropped.connected, false);
  assert.equal(dropped.left, undefined, 'a dropped connection is not the same as leaving');

  await guest.leave();
  const left = await host.expect('opponent');
  assert.equal(left.left, true);

  // The seat is free again.
  const replacement = await Client.join(host.code, 'Cass');
  await replacement.connect();
  await replacement.expect('hello');
  assert.equal((await host.expect('opponent')).name, 'Cass');
  replacement.disconnect();
});

test('a rematch needs both players and clears the round log', async () => {
  const { host, guest } = await pair();
  await host.allocate(1, [30, 30, 20, 20, 0]);
  await guest.allocate(1, [25, 25, 25, 25, 0]);
  await host.expect('reveal');
  await guest.waitFor('reveal');

  assert.equal((await host.rematch()).body.status, 'waiting');
  await guest.expect('rematch-requested');
  assert.equal((await guest.rematch()).body.status, 'started');
  await host.expect('rematch');
  await guest.expect('rematch');

  host.disconnect();
  const rejoined = new Client({ code: host.code, token: host.token, seat: host.seat });
  await rejoined.connect();
  const hello = await rejoined.expect('hello');
  assert.equal(hello.round, 1);
  assert.deepEqual(hello.history, []);
  rejoined.disconnect();
});

test('names are cleaned up and defaulted', async () => {
  const host = await Client.create('  Ada  Lovelace  ');
  assert.equal(host.name, 'Ada Lovelace'.slice(0, 12));

  const anonymous = await Client.create('');
  assert.equal(anonymous.name, 'Player 1');

  const guest = await Client.join(anonymous.code, '\u0007\u0000');
  assert.equal(guest.name, 'Player 2', 'control characters are stripped');
});

test('oversized bodies are rejected', async () => {
  const host = await Client.create('Ada');
  const response = await fetch(`${origin}/api/rooms/${host.code}/allocate`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ token: host.token, round: 1, allocation: 'x'.repeat(9000) }),
  });
  assert.equal(response.status, 413);
});
