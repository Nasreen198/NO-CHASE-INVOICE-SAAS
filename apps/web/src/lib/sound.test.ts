/** 2026-12-08: the notification sound: the setting, no chime before a click or key press, no repeats, blocked browsers. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** A stand-in for the browser's AudioContext that records the notes played. */
function fakeAudio(startState: "running" | "suspended", resumeTo: "running" | "suspended" = "running") {
  const notes: number[] = [];
  class FakeCtx {
    state = startState;
    currentTime = 0;
    destination = {};
    async resume() { this.state = resumeTo; }
    createOscillator() {
      const o = { type: "", frequency: { value: 0 }, connect: (g: unknown) => g, start: () => notes.push(o.frequency.value), stop: () => undefined };
      return o;
    }
    createGain() {
      const g = { gain: { setValueAtTime: () => undefined, exponentialRampToValueAtTime: () => undefined }, connect: () => undefined };
      return g;
    }
  }
  return { notes, FakeCtx };
}

const load = async () => { vi.resetModules(); return import("./sound"); };

describe("notification sound", () => {
  beforeEach(() => { localStorage.clear(); });
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

  it("is on by default; turning it off is remembered and announced", async () => {
    const s = await load();
    expect(s.soundOn()).toBe(true);
    const heard = vi.fn();
    window.addEventListener(s.SOUND_EVENT, heard);
    s.setSoundOn(false);
    expect(localStorage.getItem("nochase-sound")).toBe("off");
    expect(s.soundOn()).toBe(false);
    expect(heard).toHaveBeenCalledTimes(1);
    window.removeEventListener(s.SOUND_EVENT, heard);
  });

  it("never chimes before the person has clicked or typed on the page", async () => {
    const { notes, FakeCtx } = fakeAudio("suspended");
    vi.stubGlobal("AudioContext", FakeCtx);
    const s = await load();
    s.unlockOnFirstGesture();
    expect(s.chime()).toBe(false);
    expect(notes).toEqual([]);
    window.dispatchEvent(new Event("pointerdown"));
    await new Promise((r) => setTimeout(r, 0));
    expect(s.chime()).toBe(true);
    expect(notes).toHaveLength(2); // two soft notes
  });

  it("plays once for things arriving together, and not at all when off", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const { notes, FakeCtx } = fakeAudio("running");
    vi.stubGlobal("AudioContext", FakeCtx);
    const s = await load();
    expect(await s.previewSound()).toBe("played");
    expect(s.chime()).toBe(false); // right after the preview
    vi.setSystemTime(Date.now() + 6000);
    expect(s.chime()).toBe(true);
    expect(s.chime()).toBe(false); // a second event at the same moment: no duplicate sound
    vi.setSystemTime(Date.now() + 6000);
    s.setSoundOn(false);
    expect(s.chime()).toBe(false);
    expect(notes).toHaveLength(4); // the preview and one chime, two notes each
  });

  it("says when the browser blocks sound or can't play it", async () => {
    const { FakeCtx } = fakeAudio("suspended", "suspended");
    vi.stubGlobal("AudioContext", FakeCtx);
    expect(await (await load()).previewSound()).toBe("blocked");
    vi.stubGlobal("AudioContext", undefined);
    expect(await (await load()).previewSound()).toBe("unsupported");
  });

  it("remembers what was announced, per business: the first check only records, later checks return what's new", async () => {
    const s = await load();
    expect(s.newSinceLastCheck("biz1", ["draft:a", "todo:b"])).toEqual([]);
    expect(s.newSinceLastCheck("biz1", ["draft:a", "todo:b"])).toEqual([]);
    expect(s.newSinceLastCheck("biz1", ["draft:a", "todo:b", "mail:c"])).toEqual(["mail:c"]);
    // an item that left the list and comes back isn't new
    expect(s.newSinceLastCheck("biz1", ["mail:c"])).toEqual([]);
    expect(s.newSinceLastCheck("biz1", ["draft:a"])).toEqual([]);
    // another business starts with its own first check
    expect(s.newSinceLastCheck("biz2", ["draft:z"])).toEqual([]);
  });
});
