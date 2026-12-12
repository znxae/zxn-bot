// Runtime Telegram Serverless tidak punya setTimeout. pdf-lib memakainya hanya untuk
// "beristirahat" di antara objek (waitForTick), jadi cukup diganti microtask.
if (typeof globalThis.setTimeout !== 'function') {
  globalThis.setTimeout = (fn, _ms, ...args) => {
    Promise.resolve().then(() => fn(...args));
    return 0;
  };
}
