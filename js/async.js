// @ts-check

/**
 * Race a promise against a deadline without leaking either side.
 *
 * - The timer is cleared as soon as the promise settles.
 * - If the deadline wins and the promise resolves later, its value is handed to `dispose`,
 *   so a resource that arrives late (a scan handle nobody holds) can be released.
 *
 * @template T
 * @param {Promise<T>} promise
 * @param {number} ms
 * @param {() => Error} onTimeout builds the rejection reason
 * @param {(late: T) => void} [dispose]
 * @returns {Promise<T>}
 */
export function withTimeout(promise, ms, onTimeout, dispose){
  return new Promise((resolve, reject) => {
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; reject(onTimeout()); }, ms);
    promise.then(
      value => {
        if(timedOut){ dispose?.(value); return; }
        clearTimeout(timer);
        resolve(value);
      },
      err => {
        if(timedOut) return;
        clearTimeout(timer);
        reject(err);
      });
  });
}
