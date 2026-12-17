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

  async function request(){
    try{
      const s = await nav.wakeLock.request("screen");
      if(wanted && !sentinel) sentinel = s;
      else s.release().catch(() => {});
    }catch{ /* denied, or the page is hidden; reacquire() retries on return */ }
    finally{ pending = null; }
  }

  function acquire(){
    wanted = true;
    if(sentinel && !sentinel.released) return Promise.resolve();
    if(!("wakeLock" in nav)) return Promise.resolve();
    sentinel = null;
    pending ??= request();
    return pending;
  }

  function release(){
    wanted = false;
    sentinel?.release().catch(() => {});
    sentinel = null;
  }

  return {
    acquire,
    release,
    reacquire(){ return wanted ? acquire() : Promise.resolve(); }
  };
}
