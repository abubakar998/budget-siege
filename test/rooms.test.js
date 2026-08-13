import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';

import { server } from '../serve.mjs';
import { resolveLane, resolveRound } from '../src/rules.js';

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

  commit(round, step, amount) {
    return api(`/api/rooms/${this.code}/commit`, { token: this.token, round, step, amount });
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

/** Play a whole round of five lanes, host first each time. */
async function playRound(host, guest, round, hostAlloc, guestAlloc) {
  for (let step = 0; step < 5; step++) {
    await host.commit(round, step, hostAlloc[step]);
    await guest.commit(round, step, guestAlloc[step]);
    await host.waitFor('step-revealed');
    await guest.waitFor('step-revealed');
  }
  await host.waitFor('round-complete');
  await guest.waitFor('round-complete');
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
  const bad = await api(`/api/rooms/${host.code}/commit`, {
    token: 'not-a-token',
    round: 1,
    step: 0,
    amount: 20,
  });
  assert.equal(bad.status, 403);

  const stream = await fetch(`${origin}/api/rooms/${host.code}/events?token=wrong`);
  assert.equal(stream.status, 403);
  await stream.body.cancel();
});

/* --------------------------------------------------- holding a lane's pair */

test('the server holds the first commitment until the second arrives', async () => {
  const { host, guest } = await pair();

  const submitted = await host.commit(1, 0, 26);
  assert.equal(submitted.status, 200);
  assert.equal(submitted.body.status, 'waiting');

  // The guest is told a commitment exists, and nothing else.
  const locked = await guest.expect('locked');
  assert.deepEqual(Object.keys(locked).sort(), ['name', 'round', 'seat', 'step']);
  assert.equal(JSON.stringify(locked).includes('26'), false);

  // Neither side sees numbers while the guest can still change their own.
  await guest.expectSilence();
  await host.expectSilence();

  await guest.commit(1, 0, 25);

  const hostStep = await host.waitFor('step-revealed');
  const guestStep = await guest.waitFor('step-revealed');
  assert.equal(hostStep.step, 0);
  assert.equal(hostStep.mine, 26);
  assert.equal(hostStep.theirs, 25);
  assert.equal(guestStep.mine, hostStep.theirs);
  assert.equal(guestStep.theirs, hostStep.mine);
});

test('each lane is paired independently', async () => {
  const { host, guest } = await pair();

  await host.commit(1, 0, 30);
  await guest.commit(1, 0, 20);
  await host.waitFor('step-revealed');
  await guest.waitFor('step-revealed');

  // Lane 2 is its own window: the first commitment is held all over again.
  await guest.commit(1, 1, 40);
  const locked = await host.expect('locked');
  assert.equal(locked.step, 1);
  assert.equal(JSON.stringify(locked).includes('40'), false);
  await host.expectSilence();

  await host.commit(1, 1, 10);
  assert.equal((await host.waitFor('step-revealed')).step, 1);
});

test('remaining budgets are reported, and only from resolved lanes', async () => {
  const { host, guest } = await pair();

  await host.commit(1, 0, 30);
  await guest.commit(1, 0, 25);
  const step = await host.waitFor('step-revealed');
  await guest.waitFor('step-revealed');

  assert.equal(step.remaining, 70);
  assert.equal(step.opponentRemaining, 75);

  // The host commits to lane 2; the guest must not be able to derive it from a
  // budget readout before the lane resolves.
  await host.commit(1, 1, 40);
  await guest.expect('locked');
  guest.disconnect();

  const rejoined = new Client({ code: guest.code, token: guest.token, seat: guest.seat });
  await rejoined.connect();
  const hello = await rejoined.expect('hello');
  assert.equal(hello.opponentRemaining, 70, 'still the resolved-lane figure');
  assert.equal(JSON.stringify(hello).includes('40'), false);
  rejoined.disconnect();
});

test('the fifth lane completes the round', async () => {
  const { host, guest } = await pair();
  const hostAlloc = [30, 30, 20, 20, 0];
  const guestAlloc = [25, 25, 25, 25, 0];

  for (let step = 0; step < 5; step++) {
    await host.commit(1, step, hostAlloc[step]);
    await guest.commit(1, step, guestAlloc[step]);
    const revealed = await host.waitFor('step-revealed');
    await guest.waitFor('step-revealed');
    assert.equal(revealed.step, step);
  }

  const complete = await host.waitFor('round-complete');
  await guest.waitFor('round-complete');
  assert.equal(complete.round, 1);
  assert.deepEqual(complete.mine, hostAlloc);
  assert.deepEqual(complete.theirs, guestAlloc);

  // No sixth lane.
  assert.equal((await host.commit(1, 5, 0)).status, 409);
});

test('both clients resolve the same round identically', async () => {
  const { host, guest } = await pair();
  // Host takes lanes 1-3 by a hair and concedes 4 and 5: 3 lanes, a win.
  const hostAlloc = [40, 30, 30, 0, 0];
  const guestAlloc = [39, 29, 0, 16, 16];

  const hostSteps = [];
  const guestSteps = [];
  for (let step = 0; step < 5; step++) {
    await host.commit(1, step, hostAlloc[step]);
    await guest.commit(1, step, guestAlloc[step]);
    hostSteps.push(await host.waitFor('step-revealed'));
    guestSteps.push(await guest.waitFor('step-revealed'));
  }

  // Each side derives every lane from its own seat, and they agree.
  hostSteps.forEach((step, lane) => {
    const fromHost = resolveLane(step.mine, step.theirs);
    const fromGuest = resolveLane(guestSteps[lane].theirs, guestSteps[lane].mine);
    assert.equal(fromHost, fromGuest);
  });

  const a = await host.waitFor('round-complete');
  const b = await guest.waitFor('round-complete');
  const hostView = resolveRound(a.mine, a.theirs);
  const guestView = resolveRound(b.mine, b.theirs);

  assert.equal(hostView.outcome, 'player');
  assert.equal(guestView.outcome, 'ai', 'the same round, seen from the other seat');
  assert.equal(hostView.playerLanes, guestView.aiLanes);
  assert.equal(hostView.aiLanes, guestView.playerLanes);
});

/* -------------------------------------------------------------- validation */

test('commitments are validated against the lane in play', async () => {
  const { host, guest } = await pair();

  assert.equal((await host.commit(1, 3, 20)).status, 409, 'wrong lane');
  assert.equal((await host.commit(2, 0, 20)).status, 409, 'wrong round');
  assert.equal((await host.commit(1, 0, 20.5)).status, 400, 'fractional');
  assert.equal((await host.commit(1, 0, -5)).status, 400, 'negative');
  assert.equal((await host.commit(1, 0, 101)).status, 400, 'over budget');

  assert.equal((await host.commit(1, 0, 20)).status, 200);
  assert.equal(
    (await host.commit(1, 0, 80)).status,
    409,
    'no changing your mind once committed',
  );
  await guest.expect('locked');
});

test('a commitment cannot exceed what the earlier lanes left', async () => {
  const { host, guest } = await pair();

  await host.commit(1, 0, 90);
  await guest.commit(1, 0, 10);
  await host.waitFor('step-revealed');
  await guest.waitFor('step-revealed');

  assert.equal((await host.commit(1, 1, 11)).status, 400, 'only 10 left');
  assert.equal((await host.commit(1, 1, 10)).status, 200, 'exactly 10 is fine');
});

test('a stale client posting the old endpoint is told to reload', async () => {
  const host = await Client.create('Ada');
  const stale = await api(`/api/rooms/${host.code}/allocate`, {
    token: host.token,
    round: 1,
    allocation: [20, 20, 20, 20, 20],
  });
  assert.equal(stale.status, 409);
  assert.match(stale.body.error, /reload/i);
});

/* ---------------------------------------------------------- round advance */

test('lanes advance on their own; rounds need both players', async () => {
  const { host, guest } = await pair();
  await playRound(host, guest, 1, [30, 30, 20, 20, 0], [25, 25, 25, 25, 0]);

  assert.equal((await host.next_(1)).body.status, 'waiting');
  await guest.expect('next-requested');
  await host.expectSilence();

  assert.equal((await guest.next_(1)).body.status, 'started');
  assert.deepEqual(await host.expect('round'), { round: 2 });
  assert.deepEqual(await guest.waitFor('round'), { round: 2 });

  // Round 1 commitments are no longer accepted, and the budget is fresh.
  assert.equal((await host.commit(1, 0, 20)).status, 409);
  assert.equal((await host.commit(2, 0, 100)).status, 200, 'a full budget again');
});

/* -------------------------------------------------------------- reconnect */

test('a reconnecting player resumes at the exact lane', async () => {
  const { host, guest } = await pair();
  await playRound(host, guest, 1, [30, 30, 20, 20, 0], [25, 25, 25, 25, 0]);
  await host.next_(1);
  await guest.next_(1);
  await host.expect('round');
  await guest.waitFor('round');

  // Two lanes of round 2 are done; the third is open and the host has committed.
  await host.commit(2, 0, 40);
  await guest.commit(2, 0, 30);
  await host.waitFor('step-revealed');
  await guest.waitFor('step-revealed');
  await host.commit(2, 1, 20);
  await guest.commit(2, 1, 25);
  await host.waitFor('step-revealed');
  await guest.waitFor('step-revealed');
  await host.commit(2, 2, 15);
  await guest.expect('locked');

  host.disconnect();
  const rejoined = new Client({ code: host.code, token: host.token, seat: host.seat });
  await rejoined.connect();
  const hello = await rejoined.expect('hello');

  assert.equal(hello.round, 2);
  assert.equal(hello.step, 2, 'back on the lane that was open');
  assert.equal(hello.history.length, 1, 'the completed round is replayable');
  assert.deepEqual(hello.history[0].mine, [30, 30, 20, 20, 0]);
  assert.deepEqual(hello.steps, [
    { lane: 0, mine: 40, theirs: 30 },
    { lane: 1, mine: 20, theirs: 25 },
  ]);
  assert.equal(hello.mine, 15, 'its own commitment to the open lane comes back');
  assert.equal(hello.remaining, 40);
  assert.equal(hello.opponentCommitted, false);
  rejoined.disconnect();
});

test('a reconnecting player is never handed the opponent pending commitment', async () => {
  const { host, guest } = await pair();
  await guest.commit(1, 0, 60);
  await host.expect('locked');

  host.disconnect();
  const rejoined = new Client({ code: host.code, token: host.token, seat: host.seat });
  await rejoined.connect();
  const hello = await rejoined.expect('hello');

  assert.equal(hello.mine, null, 'the host has not committed');
  assert.equal(hello.opponentCommitted, true, 'only the fact of it');
  assert.equal(JSON.stringify(hello).includes('60'), false, 'never the number');
  assert.equal(hello.opponentRemaining, 100, 'nothing of theirs has resolved');
  rejoined.disconnect();
});

/* ------------------------------------------------------------ seats, exits */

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
  await playRound(host, guest, 1, [30, 30, 20, 20, 0], [25, 25, 25, 25, 0]);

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
  assert.equal(hello.step, 0);
  assert.deepEqual(hello.history, []);
  assert.deepEqual(hello.steps, []);
  assert.equal(hello.remaining, 100);
  rejoined.disconnect();
});

test('names are cleaned up and defaulted', async () => {
  const host = await Client.create('  Ada  Lovelace  ');
  assert.equal(host.name, 'Ada Lovelace'.slice(0, 12));

  const anonymous = await Client.create('');
  assert.equal(anonymous.name, 'Player 1');

  const guest = await Client.join(anonymous.code, ' ');
  assert.equal(guest.name, 'Player 2', 'control characters are stripped');
});

test('oversized bodies are rejected', async () => {
  const host = await Client.create('Ada');
  const response = await fetch(`${origin}/api/rooms/${host.code}/commit`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ token: host.token, round: 1, step: 0, amount: 'x'.repeat(9000) }),
  });
  assert.equal(response.status, 413);
});
