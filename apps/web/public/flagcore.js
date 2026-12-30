// Saved by FlagCore's setup, for a website that is separate from its server (D-69). It must be the first script in the <head>.
// Nothing happens, and nothing is sent to FlagCore, until the website's own server says that this user is in a running test
// of the Evaluation Lab. Nothing here may ever break the website.
(() => {
  "use strict";
  const FLAGCORE = "https://flagcore-app.vercel.app";
  const HEADER = "flagcore-test";
  const ownFetch = window.fetch.bind(window);
  const current = () => window.flagcoreTest;
  let listening = false;

  function report(problem) {
    const test = current();
    if (test?.report) test.report(problem);
    else if (test && test.errors.length < 20) test.errors.push(problem);
  }
  function listen() {
    if (listening) return;
    listening = true;
    addEventListener("error", ({ error, message }) => (error || message) && report(error || message));
    addEventListener("unhandledrejection", ({ reason }) => report(reason));
    const write = console.error;
    console.error = (...parts) => {
      write.apply(console, parts);
      report(parts);
    };
  }

  function start(text) {
    if (!text) return;
    try {
      const found = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), (sign) => sign.charCodeAt(0))));
      // Any server can answer with this header. Only this one address may add a script.
      if (found.address !== `${FLAGCORE}/api/v1`) return;
      if (current()?.pass === found.pass) return current().learn?.(found);
      current()?.end?.();
      window.flagcoreTest = { ...found, errors: [], requests: [], fetch: ownFetch };
      listen();
      const script = document.createElement("script");
      script.src = `${FLAGCORE}/feedback.js`;
      script.async = true;
      document.head.append(script);
    } catch {
      // Not from FlagCore.
    }
  }

  window.fetch = (...parts) => {
    const reply = ownFetch(...parts);
    const test = current();
    const request = [parts[0], parts[1], reply, Date.now()];
    if (test?.request) test.request(request);
    else if (test && test.requests.length < 50) test.requests.push(request);
    reply.then(({ headers }) => start(headers.get(HEADER)), () => {});
    return reply;
  };
  const { open } = XMLHttpRequest.prototype;
  XMLHttpRequest.prototype.open = function (...parts) {
    // Asking for one header by its name would print a warning when the server doesn't show it.
    this.addEventListener("load", () => start(/^flagcore-test: *(\S+)/im.exec(this.getAllResponseHeaders())?.[1]), { once: true });
    return open.apply(this, parts);
  };
})();
