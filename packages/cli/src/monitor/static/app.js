// Cairntrail monitor client. All untrusted text is inserted with textContent only.

(() => {
  const token = document.querySelector('meta[name="cairntrail-token"]').getAttribute("content");
  const $ = (id) => document.getElementById(id);
  const el = (tag, text, cls) => {
    const e = document.createElement(tag);
    if (text !== undefined && text !== null) e.textContent = String(text);
    if (cls) e.className = cls;
    // Height-capped, scrollable text must be reachable by keyboard (WCAG 2.1.1).
    if (tag === "pre") e.tabIndex = 0;
    return e;
  };
  // Height-capped lists scroll; give them a keyboard stop and a name (WCAG 2.1.1, axe
  // scrollable-region-focusable). Done here because they are not interactive elements.
  for (const id of ["timeline", "activity"]) {
    const list = document.getElementById(id);
    if (list) {
      list.tabIndex = 0;
      list.setAttribute("aria-labelledby", `h-${id}`);
    }
  }
  const api = async (path, init = {}) => {
    const res = await fetch(path, {
      ...init,
      headers: { ...(init.headers || {}), "X-Cairntrail-Token": token },
    });
    if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
    return res.json();
  };
  const row = (cells) => {
    const tr = el("tr");
    for (const c of cells)
      tr.append(
        c instanceof Node
          ? (() => {
              const td = el("td");
              td.append(c);
              return td;
            })()
          : el("td", c),
      );
    return tr;
  };
  const fill = (id, nodes) => {
    const t = $(id);
    t.replaceChildren(...nodes);
  };
  const fmt = (iso) => (iso ? new Date(iso).toLocaleString() : "never");

  // A table wider than its card scrolls sideways, so keyboard users must be able to focus the
  // scrolling region and hear what it holds. Set here because the markup linter treats a focusable
  // wrapper as an error while WCAG requires one.
  for (const el of document.querySelectorAll(".table-wrap")) {
    el.tabIndex = 0;
    el.setAttribute("role", "region");
    el.setAttribute("aria-label", el.dataset.label || "Table");
  }

  function render(o) {
    const s = o.status;
    $("p-name").textContent = o.project.name;
    $("p-root").textContent = o.project.root;
    $("p-id").textContent = o.project.id;
    $("p-ledger").textContent =
      `head rev ${s.ledgerHead}${s.ledgerChainBrokenAt ? ` (hash chain broken at rev ${s.ledgerChainBrokenAt})` : ", hash chain verified"}${s.ledgerUnreadableLine ? `; line ${s.ledgerUnreadableLine} is unreadable, publishing is refused` : ""}`;
    $("p-indexed").textContent = fmt(s.freshness.indexedAt);
    $("version").textContent = `v${o.version}`;
    const f = $("freshness");
    f.className = `pill ${s.freshness.stale ? "warn" : ""}`;
    const changes = [];
    if (s.freshness.changedSinceIndex)
      changes.push(`${s.freshness.changedSinceIndex} session(s) changed`);
    if (s.freshness.newSinceIndex) changes.push(`${s.freshness.newSinceIndex} new`);
    f.textContent = s.freshness.indexedAt
      ? s.freshness.stale
        ? `${changes.join(", ")} since index`
        : "index fresh"
      : "never indexed";
    const cov = s.admission ? s.admission.coverage : [];
    fill(
      "coverage",
      cov.map((c) =>
        row([
          c.label,
          c.discovered,
          c.admitted,
          c.rejected,
          c.quarantined,
          Object.entries(c.reasons)
            .map(([k, v]) => `${k}: ${v}`)
            .join(", "),
          c.warnings,
        ]),
      ),
    );
    const sess = s.admission ? s.admission.sessions : [];
    fill(
      "sessions",
      sess.map((x) =>
        row([x.adapter, x.sessionId.slice(0, 12), x.status, x.reason, x.warnings.join("; ")]),
      ),
    );
    fill(
      "consumers",
      Object.values(s.consumers).map((c) =>
        row([c.consumer, c.acquiredRev, fmt(c.acquiredAt), c.receiptId.slice(0, 8)]),
      ),
    );
    fill(
      "items",
      o.items
        .slice()
        .reverse()
        .map((r) => {
          const li = el("li");
          li.append(
            el("span", r.item.kind.replace("_", " "), "tag"),
            el("span", `rev ${r.item.rev} · ${r.item.agent} · `),
            el("span", r.item.text),
          );
          if (r.item.rationale) li.append(el("div", `Rationale: ${r.item.rationale}`, "muted"));
          if (r.item.command)
            li.append(
              el(
                "div",
                `Command: ${r.item.command}${r.item.exitCode !== undefined ? ` (exit ${r.item.exitCode})` : ""}`,
                "mono",
              ),
            );
          if (r.state !== "active")
            li.append(el("div", `${r.state}: ${r.reasons.join("; ")}`, `state-${r.state}`));
          return li;
        }),
    );
    fill(
      "returned",
      o.returned.length
        ? o.returned.map((h) => {
            const d = el("div", null, "returned");
            d.append(
              el(
                "h3",
                `${h.consumer}: context returned ${fmt(h.returnedAt)} (receipt ${h.receipt.id.slice(0, 8)}, rev ${h.receipt.fromRev} -> ${h.receipt.toRev})`,
              ),
            );
            d.append(el("div", `Agent used it: ${h.usedEvidence}`, "muted"));
            const det = el("details");
            det.append(el("summary", "Reviewed handoff"), el("pre", h.handoff));
            d.append(det);
            return d;
          })
        : [el("p", "No context has been returned yet.", "muted")],
    );
    fill(
      "activity",
      o.activity.map((a) => {
        const li = el("li");
        li.append(
          el("span", a.type, "tag"),
          el("span", `${fmt(a.at)} · ${a.actor} · `),
          el("span", a.summary),
        );
        return li;
      }),
    );
  }

  async function load() {
    try {
      render(await api("/api/overview"));
      const t = await api("/api/timeline");
      fill(
        "timeline",
        t.map((e) => {
          const li = el("li");
          li.append(
            el("span", e.agent, "tag"),
            el("span", `${fmt(e.at)} · ${e.source} · `),
            el("span", e.text),
          );
          return li;
        }),
      );
    } catch (e) {
      $("freshness").className = "pill danger";
      $("freshness").textContent = `error: ${e.message}`;
    }
  }

  $("refresh").addEventListener("click", async () => {
    $("refresh").disabled = true;
    try {
      render(
        await api("/api/refresh", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: "{}",
        }),
      );
    } catch (e) {
      $("freshness").textContent = `error: ${e.message}`;
    } finally {
      $("refresh").disabled = false;
    }
  });

  $("search-form").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const q = $("q").value.trim();
    if (!q) return;
    const out = $("search-results");
    out.replaceChildren(el("p", "Searching…", "muted"));
    try {
      const r = await api(`/api/search?q=${encodeURIComponent(q)}`);
      const nodes = [
        el(
          "p",
          `${r.transcriptHits.length} transcript hit(s), ${r.ledgerHits.length} ledger item(s) in this project. No other project is searched.`,
          "muted",
        ),
      ];
      for (const l of r.ledgerHits)
        nodes.push(
          el("div", `ledger rev ${l.item.rev} [${l.item.kind}, ${l.state}] ${l.item.text}`),
        );
      for (const h of r.transcriptHits) {
        const d = el("div", null, "returned");
        d.append(el("h3", `${h.harness} · ${h.sessionId.slice(0, 8)} · ${fmt(h.updated)}`));
        for (const m of h.messages.slice(0, 6)) d.append(el("pre", `${m.role}: ${m.text}`));
        nodes.push(d);
      }
      out.replaceChildren(...nodes);
    } catch (e) {
      out.replaceChildren(el("p", `error: ${e.message}`));
    }
  });

  const root = document.documentElement;
  const saved = localStorage.getItem("ct-theme");
  if (saved) root.dataset.theme = saved;
  $("theme").addEventListener("click", () => {
    const dark = root.dataset.theme
      ? root.dataset.theme === "dark"
      : matchMedia("(prefers-color-scheme: dark)").matches;
    root.dataset.theme = dark ? "light" : "dark";
    localStorage.setItem("ct-theme", root.dataset.theme);
  });

  load();
})();
