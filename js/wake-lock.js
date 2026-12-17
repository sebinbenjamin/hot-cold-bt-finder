// @ts-check
/* Keeps the screen on while hunting. The browser drops a wake lock whenever the page is hidden,
   so the owner calls reacquire() on return. Two races are handled: a release() that lands while
   a request is in flight releases the late sentinel, and overlapping acquire() calls share one
   request instead of each leaving a sentinel behind. */

/** @param {Navigator} [nav] */
export function createWakeLock(nav = navigator){
  /** @type {WakeLockSentinel | null} */
  let sentinel = null;
  /** @type {Promise<void> | null} */
  let pending = null;
  let wanted = false;
  let retryNeeded = false;

  async function request(){
    try{
      const s = await nav.wakeLock.request("screen");
      if(wanted && !sentinel) sentinel = s;
      else s.release().catch(() => {});
    }catch{ /* denied, or the page is hidden; reacquire() retries on return */ }
  }

  /** @returns {Promise<void>} */
  function acquire(){
    wanted = true;
    if(sentinel && !sentinel.released) return Promise.resolve();
    if(!("wakeLock" in nav)) return Promise.resolve();
    sentinel = null;
    pending ??= request().then(() => {
      pending = null;
      const retry = retryNeeded && wanted && !sentinel;
      retryNeeded = false;
      if(retry) return acquire();
      return;
    });
    return pending;
  }

  function release(){
    wanted = false;
    retryNeeded = false;
    sentinel?.release().catch(() => {});
    sentinel = null;
  }

  return {
    acquire,
    release,
    reacquire(){
      if(!wanted) return Promise.resolve();
      if(pending) retryNeeded = true;
      return acquire();
    }
  };
}
