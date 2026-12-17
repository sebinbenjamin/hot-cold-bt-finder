// @ts-check
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { byId, setText, h } from "../../js/ui/dom.js";

/**
 * @param {object} fakeDoc
 * @param {() => void} fn
 */
function withFakeDocument(fakeDoc, fn){
  const prev = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", { configurable: true, value: fakeDoc });
  try{
    fn();
  }finally{
    if(prev) Object.defineProperty(globalThis, "document", prev);
    else delete /** @type {any} */ (globalThis).document;
  }
}

describe("dom helpers", () => {
  it("setText writes only when the text actually changes", () => {
    let value = "initial";
    let writes = 0;
    const el = /** @type {Element} */ (/** @type {unknown} */ ({
      get textContent(){ return value; },
      set textContent(v){ value = v ?? ""; writes++; }
    }));

    setText(el, "initial");
    assert.equal(writes, 0);

    setText(el, "updated");
    assert.equal(value, "updated");
    assert.equal(writes, 1);

    setText(el, "updated");
    assert.equal(writes, 1);
  });

  it("byId returns matching elements and throws when missing or wrong type", () => {
    class FakeElement {}
    class FakeButton extends FakeElement {}
    class FakeDiv extends FakeElement {}

    const btn = new FakeButton();
    const div = new FakeDiv();
    /** @type {Record<string, FakeElement>} */
    const map = { btn, div };

    withFakeDocument({ getElementById: (/** @type {string} */ id) => map[id] ?? null }, () => {
      assert.equal(byId("btn", /** @type {any} */ (FakeButton)), btn);
      assert.throws(
        () => byId("missing", /** @type {any} */ (FakeButton)),
        /#missing is missing or not a FakeButton\./
      );
      assert.throws(
        () => byId("div", /** @type {any} */ (FakeButton)),
        /#div is missing or not a FakeButton\./
      );
    });
  });

  it("h creates an element and sets className only when provided", () => {
    withFakeDocument({
      createElement: (/** @type {string} */ tag) => ({ tagName: tag, className: "" })
    }, () => {
      const a = /** @type {any} */ (h("span", "eyebrow"));
      assert.equal(a.tagName, "span");
      assert.equal(a.className, "eyebrow");

      const b = /** @type {any} */ (h("div"));
      assert.equal(b.tagName, "div");
      assert.equal(b.className, "");
    });
  });
});
