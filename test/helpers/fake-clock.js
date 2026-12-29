export class FakeClock {
  time = 0;
  timers = new Map();

  now() {
    return this.time;
  }

  schedule(delayMs, callback) {
    const key = Symbol();
    this.timers.set(key, { at: this.time + delayMs, callback });
    return () => this.timers.delete(key);
  }

  elapseWithoutCallbacks(ms) {
    this.time += ms;
  }

  advance(ms) {
    const end = this.time + ms;
    while (this.timers.size) {
      const [key, timer] = [...this.timers].sort((left, right) => left[1].at - right[1].at)[0];
      if (timer.at > end) break;
      this.time = Math.max(this.time, timer.at);
      this.timers.delete(key);
      timer.callback();
    }
    this.time = end;
  }
}
