// @ts-check
/* Keeps the screen on while hunting. The browser drops a wake lock whenever the page is hidden,
   so the owner calls reacquire() on return; a release() that lands while a request is still in
   flight releases the late sentinel instead of leaking it. */

export function createWakeLock(nav = navigator){
  /** @type {WakeLockSentinel | null} */
  let sentinel = null;
  let wanted = false;

  async function acquire(){
    wanted = true;
    if(sentinel && !sentinel.released) return;
    if(!("wakeLock" in nav)) return;
    try{
      const s = await nav.wakeLock.request("screen");
      if(wanted) sentinel = s;
      else s.release().catch(() => {});
    }catch{ /* denied, or the page is hidden; reacquire() retries on return */ }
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
