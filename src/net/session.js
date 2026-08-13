/**
 * Client end of a two-player room.
 *
 * Events emitted (see server/rooms.mjs for the other end):
 *   hello          { code, seat, name, round, step, opponent, history, steps,
 *                    mine, opponentCommitted, remaining, opponentRemaining }
 *   opponent       { name, connected, left }
 *   locked         { seat, name, round, step }  they committed — never what to
 *   step-revealed  { round, step, mine, theirs, remaining, opponentRemaining }
 *   round-complete { round, mine, theirs }      all five lanes resolved
 *   round          { round }                    both asked to advance
 *   rematch        { round }
 *   closed         { reason }
 *   error          { message }
 */

const STORAGE_KEY = 'budget-siege.session';

export class OnlineSession {
  #handlers = new Map();
  #stream = null;
  #closed = false;

  constructor({ code, token, seat, name }) {
    this.code = code;
    this.token = token;
    this.seat = seat;
    this.name = name;
    this.opponentName = 'Opponent';
    this.opponentConnected = false;
  }

  static async create(name) {
    return new OnlineSession(await post('/api/rooms', { name }));
  }

  static async join(code, name) {
    const clean = String(code).trim().toUpperCase();
    if (!/^[A-Z0-9]{4}$/.test(clean)) throw new Error('Room codes are 4 characters');
    return new OnlineSession(await post(`/api/rooms/${clean}/join`, { name }));
  }

  /** Restore the session a refresh interrupted, if there is one. */
  static restore() {
    try {
      const saved = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? 'null');
      return saved?.code && saved?.token ? new OnlineSession(saved) : null;
    } catch {
      return null;
    }
  }

  remember() {
    try {
      sessionStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ code: this.code, token: this.token, seat: this.seat, name: this.name }),
      );
    } catch {
      // Private browsing and the like: the session simply will not survive a
      // refresh, which is not worth failing over.
    }
  }

  static forget() {
    try {
      sessionStorage.removeItem(STORAGE_KEY);
    } catch {}
  }

  on(type, handler) {
    this.#handlers.set(type, handler);
    return this;
  }

  #emit(type, detail) {
    this.#handlers.get(type)?.(detail);
  }

  connect() {
    if (this.#stream) return this;
    const url = `/api/rooms/${this.code}/events?token=${encodeURIComponent(this.token)}`;
    this.#stream = new EventSource(url);

    for (const type of [
      'hello',
      'opponent',
      'locked',
      'step-revealed',
      'round-complete',
      'round',
      'rematch',
      'next-requested',
      'rematch-requested',
      'closed',
    ]) {
      this.#stream.addEventListener(type, (event) => {
        const detail = JSON.parse(event.data);
        if (type === 'hello') {
          this.seat = detail.seat;
          this.name = detail.name;
          this.opponentName = detail.opponent?.name ?? 'Opponent';
          this.opponentConnected = Boolean(detail.opponent?.connected);
        }
        if (type === 'opponent') {
          this.opponentName = detail.name ?? this.opponentName;
          this.opponentConnected = detail.connected;
        }
        this.#emit(type, detail);
      });
    }

    // EventSource retries on its own; only report it if we have given up.
    this.#stream.onerror = () => {
      if (this.#closed) return;
      this.#emit('offline', { readyState: this.#stream.readyState });
    };

    return this;
  }

  /** Commit to one lane. The server holds it until the other side commits too. */
  commit(round, step, amount) {
    return this.#post('commit', { round, step, amount });
  }

  requestNext(round) {
    return this.#post('next', { round });
  }

  requestRematch() {
    return this.#post('rematch', {});
  }

  async leave() {
    this.#closed = true;
    try {
      await this.#post('leave', {});
    } catch {
      // Leaving is best-effort; the room reaper cleans up either way.
    }
    this.close();
    OnlineSession.forget();
  }

  close() {
    this.#closed = true;
    this.#stream?.close();
    this.#stream = null;
  }

  #post(action, body) {
    return post(`/api/rooms/${this.code}/${action}`, { ...body, token: this.token });
  }
}

async function post(path, body) {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error ?? `Request failed (${response.status})`);
  return payload;
}
