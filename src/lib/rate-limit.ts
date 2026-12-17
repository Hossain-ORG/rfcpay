/**
 * Small fixed-window limiter kept in process memory (Edge- and Node-compatible).
 * Good enough for the single-process deployment this app targets.
 */
const MAX_KEYS = 10_000;

export class RateLimiter {
  private hits = new Map<string, { count: number; resetAt: number }>();

  constructor(
    private readonly max: number,
    private readonly windowMs: number,
  ) {}

  /** True when `key` has used up its allowance for the current window. */
  isBlocked(key: string, now = Date.now()): boolean {
    const h = this.hits.get(key);
    return !!h && h.resetAt > now && h.count >= this.max;
  }

  hit(key: string, now = Date.now()): void {
    const h = this.hits.get(key);
    if (h && h.resetAt > now) {
      h.count += 1;
      return;
    }
    if (this.hits.size >= MAX_KEYS) {
      for (const [k, v] of this.hits) if (v.resetAt <= now) this.hits.delete(k);
      if (this.hits.size >= MAX_KEYS) this.hits.clear();
    }
    this.hits.set(key, { count: 1, resetAt: now + this.windowMs });
  }

  reset(key: string): void {
    this.hits.delete(key);
  }
}

/**
 * Failed admin logins. `x-forwarded-for` can be forged when no proxy sits in front,
 * so a looser global cap backs up the per-IP one.
 */
export class LoginGuard {
  private perIp = new RateLimiter(10, 15 * 60_000);
  private global = new RateLimiter(100, 15 * 60_000);

  private ip(headers: Headers): string {
    return headers.get("x-forwarded-for")?.split(",")[0].trim() || headers.get("x-real-ip") || "unknown";
  }

  isBlocked(headers: Headers): boolean {
    return this.perIp.isBlocked(this.ip(headers)) || this.global.isBlocked("all");
  }

  fail(headers: Headers): void {
    this.perIp.hit(this.ip(headers));
    this.global.hit("all");
  }

  succeed(headers: Headers): void {
    this.perIp.reset(this.ip(headers));
  }
}
