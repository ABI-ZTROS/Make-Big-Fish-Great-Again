/**
 * Make Big Fish Great Again (MBFGA) — Client half (browser).
 *
 * Renders a gear selector in the session header actions. Registers into the
 * session-scoped `conversation.session.header.actions` list slot with an
 * `inject: (sessionId) => ({ sessionId })` function, following the model-
 * selection bundle's proven slot pattern. All state lives on the host and is
 * read/written through the package-private `/mbfga/api/*` HTTP surface served
 * by the node half — no fragile Remote/BFF imports.
 *
 * ES module handshake: `window.__ModuleLoader__.load({ id, factory })`.
 * `react` stays external; the loader-provided require resolves it.
 */
window.__ModuleLoader__.load({ id: "mbfga", factory: function (require) {
  const React = require("react");
  const h = React.createElement;

  let GEAR_CACHE = null;
  let HIGH_GEAR_IDS = ["insane", "heavy-engineering"]; // replaced by /gears (single source of truth)
  // ── i18n: strings come from /locale so UI text lives in locale/*.json only. ──
  let L10N = {};
  let L10N_READY = null;
  function t(key, fallback) {
    const v = L10N && L10N[key];
    return (typeof v === "string" && v.length > 0) ? v : (fallback !== undefined ? fallback : key);
  }
  function loadLocale() {
    if (L10N_READY) return L10N_READY;
    const lang = (typeof navigator !== "undefined" && navigator.language) ? navigator.language : "zh";
    L10N_READY = fetch("/mbfga/api/locale?lang=" + encodeURIComponent(lang), { headers: { accept: "application/json" } })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) { if (d && d.strings) L10N = d.strings; return L10N; })
      .catch(function () { return L10N; });
    return L10N_READY;
  }
  async function getGears() {
    if (GEAR_CACHE) return GEAR_CACHE;
    const res = await fetch("/mbfga/api/gears", { headers: { accept: "application/json" } });
    if (!res.ok) throw new Error("MBFGA /gears HTTP " + res.status);
    const data = await res.json();
    GEAR_CACHE = data.gears || [];
    // The host owns gear risk; adopt whatever it declares instead of duplicating it.
    if (Array.isArray(data.highGears)) HIGH_GEAR_IDS = data.highGears.slice();
    return GEAR_CACHE;
  }

  async function getCurrent(sessionId) {
    const q = sessionId ? "?session=" + encodeURIComponent(sessionId) : "";
    const res = await fetch("/mbfga/api/current" + q, { headers: { accept: "application/json" } });
    if (!res.ok) throw new Error("MBFGA /current HTTP " + res.status);
    return res.json();
  }

  async function setGear(sessionId, gear, label) {
    const res = await fetch("/mbfga/api/set", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ session: sessionId || null, gear, label: label || undefined }),
    });
    const data = await res.json();
    if (!res.ok) {
      const err = new Error("MBFGA /set HTTP " + res.status);
      err.needsConsent = !!(data && data.needsConsent);
      err.payload = data;
      throw err;
    }
    return data;
  }

  async function getHighGate(sessionId) {
    const q = sessionId ? "?session=" + encodeURIComponent(sessionId) : "";
    const res = await fetch("/mbfga/api/high-gate" + q, { headers: { accept: "application/json" } });
    if (!res.ok) throw new Error("MBFGA /high-gate HTTP " + res.status);
    return res.json();
  }

  async function activateHigh(sessionId, gear, challenge, noticeVersion, confirmWord, label, opts) {
    const res = await fetch("/mbfga/api/activate-high", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        session: sessionId || null, gear, challenge, noticeVersion, confirmWord,
        label: label || undefined,
        unlimited: !!(opts && opts.unlimited),
        disclaimerAccepted: !!(opts && opts.disclaimerAccepted),
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error("MBFGA /activate-high HTTP " + res.status + ": " + (data && data.error));
    return data;
  }

  async function resetGear(sessionId) {
    const res = await fetch("/mbfga/api/reset", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ session: sessionId || null }),
    });
    if (!res.ok) throw new Error("MBFGA /reset HTTP " + res.status);
    return res.json();
  }

  async function getPrompt(sessionId) {
    const q = sessionId ? "?session=" + encodeURIComponent(sessionId) : "";
    const res = await fetch("/mbfga/api/prompt" + q, { headers: { accept: "application/json" } });
    if (!res.ok) throw new Error("MBFGA /prompt HTTP " + res.status);
    return res.json();
  }

  async function getHealth() {
    const res = await fetch("/mbfga/api/health", { headers: { accept: "application/json" } });
    if (!res.ok) throw new Error("MBFGA /health HTTP " + res.status);
    return res.json();
  }

  async function getMeter() {
    const res = await fetch("/mbfga/api/meter", { headers: { accept: "application/json" } });
    if (!res.ok) throw new Error("MBFGA /meter HTTP " + res.status);
    return res.json();
  }

  async function postAction(method, action, body) {
    const res = await fetch("/mbfga/api/" + action, {
      method, headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify(body || {}),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error("MBFGA /" + action + " HTTP " + res.status + ": " + (data && data.error));
    return data;
  }

  async function getAuditEvents() {
    const res = await fetch("/mbfga/api/audit", { headers: { accept: "application/json" } });
    if (!res.ok) throw new Error("MBFGA /audit HTTP " + res.status);
    return res.json();
  }

  async function getState(sessionId) {
    const q = sessionId ? "?session=" + encodeURIComponent(sessionId) : "";
    const res = await fetch("/mbfga/api/state" + q, { headers: { accept: "application/json" } });
    if (!res.ok) throw new Error("MBFGA /state HTTP " + res.status);
    return res.json();
  }

  async function getRot(sessionId) {
    const q = sessionId ? "?sessionId=" + encodeURIComponent(sessionId) : "";
    const res = await fetch("/mbfga/api/rot" + q, { headers: { accept: "application/json" } });
    if (!res.ok) throw new Error("MBFGA /rot HTTP " + res.status);
    return res.json();
  }

  async function setInjection(enabled) {
    const res = await fetch("/mbfga/api/injection", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ enabled: !!enabled }),
    });
    if (!res.ok) throw new Error("MBFGA /injection HTTP " + res.status);
    return res.json();
  }

  async function panicInjection() {
    const res = await fetch("/mbfga/api/panic", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({}),
    });
    if (!res.ok) throw new Error("MBFGA /panic HTTP " + res.status);
    return res.json();
  }

  async function setOverride(gear, text) {
    const res = await fetch("/mbfga/api/override", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ gear, text: text || "" }),
    });
    if (!res.ok) throw new Error("MBFGA /override HTTP " + res.status);
    return res.json();
  }

  function useGear(sessionId) {
    const st = React.useState(null);
    const state = st[0], setState = st[1];
    React.useEffect(function () {
      let alive = true;
      getGears().then(function (gears) {
        if (!alive) return;
        return getCurrent(sessionId).then(function (cur) {
          if (!alive) return;
          setState({ gears, current: cur.gear, label: cur.label, autoChosen: cur.autoChosen || null, loading: false });
        });
      }).catch(function (e) {
        console.error("MBFGA load failed", e);
        if (alive) setState({ gears: [], current: null, label: null, loading: false, error: String((e && e.message) || e) });
      });
      return function () {
        alive = false;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [sessionId]);
    return [state, setState];
  }

  const SECOND_WARNING_TTL_MS = 5000; // second-disclaimer read window
  const overlay = { position: "fixed", left: 0, top: 0, right: 0, bottom: 0, zIndex: 2147483000,
    background: "rgba(0,0,0,0.45)", display: "flex", alignItems: "center", justifyContent: "center",
    padding: 16, boxSizing: "border-box" };
  const card = { background: "var(--dsw-alias-bg-layer-2,#fff)", border: "1px solid var(--dsw-alias-border-l2,#ccc)",
    padding: 18, borderRadius: 12, width: "min(520px, 92vw)", maxWidth: "92vw",
    color: "inherit", boxShadow: "0 10px 40px rgba(0,0,0,.35)" };
  const btn = { padding: "7px 14px", borderRadius: 6, cursor: "pointer", fontSize: 13 };

  function HighGearConsentDialog(props) {
    // props: { gear, gearLabel, sessionId, onClose, onGranted }
    const [l, setL] = React.useState({ word: "", check: false, read: false, unlimited: false, err: "", busy: false });
    const [kind, setKind] = React.useState(0); // 0 = bounded, 1 = unlimited second warning
    const [d, setD] = React.useState({ word: "", read: false, err: "", busy: false });
    const countMs = 40000;
    const [start] = React.useState(Date.now());
    const [, setNow] = React.useState(0);
    React.useEffect(function () {
      const t = setInterval(function () { if (!document.hidden) setNow(Date.now()); }, 500);
      return function () { clearInterval(t); };
    }, []);
    const elapsed = Date.now() - start;
    const timeUp = elapsed >= countMs;
    const ready = timeUp && l.check && l.read && l.word.trim().toUpperCase() === "ENABLE_MAX";
    const remainSec = Math.max(0, Math.ceil((countMs - elapsed) / 1000));

    // --- second-level disclaimer state (unlimited) ---
    const [dStart, setDStart] = React.useState(0);
    React.useEffect(function () {
      if (kind === 1 && dStart === 0) setDStart(Date.now());
    }, [kind]);
    const dElapsed = dStart ? Date.now() - dStart : 0;
    const dTimeUp = dElapsed >= SECOND_WARNING_TTL_MS;
    const dReady = dTimeUp && d.read && d.word.trim().toUpperCase() === "ENABLE_MAX";
    const dSec = Math.max(0, Math.ceil((SECOND_WARNING_TTL_MS - dElapsed) / 1000));

    const agree = h("div", {
      style: { maxHeight: 170, overflow: "auto", margin: "10px 0 8px", fontSize: 12, lineHeight: 1.6,
        border: "1px solid var(--dsw-alias-border-l2,#ccc)", borderRadius: 8, padding: "10px 12px" },
    }, [
      h("div", { style: { fontWeight: 700, marginBottom: 6 } }, "高风险档位授权 — 请在开启前完整阅读："),
      h("div", {}, [
        h("div", {}, "· 此档会让 agent 输出极度详尽，token 消耗可能非常高；"),
        h("div", {}, "· 会触发大量工具调用与长时间运行；"),
        h("div", {}, "· 可能因此产生高额费用；"),
        h("div", {}, "· 默认授权对当前会话有效 10 分钟；勾选下方「无时间限制」则不设限；"),
        h("div", {}, "· 授权仅允许由人来确认，Agent 无法自行进入高档位；"),
      ]),
      h("div", { style: { marginTop: 8, color: "var(--dsw-warn,#b45309)", fontWeight: 600 } },
        "达成后仍可随时点「⛔ 紧急停用」立即关闭注入。"),
    ]);

    const unlimBox = h("label", { style: { display: "flex", gap: 8, alignItems: "center", margin: "4px 0 12px", fontSize: 13, cursor: "pointer" } },
      h("input", { type: "checkbox", checked: !!l.unlimited, onChange: function (ev) {
        const u = !l.unlimited;
        // 每次重新勾选无时间限制，重置二级警告层
        setL({ ...l, unlimited: u });
        if (u) { setKind(1); setD({ word: "", read: false, err: "", busy: false }); setDStart(0); }
      } }),
      h("span", { title: "不勾选则授权在 10 分钟后自动失效" },
        "无时间限制（授权将持续有效，直至你手动取消）"));

    // --- unlimited overlay ---
    if (kind === 1) {
      return h("div", {
        onClick: function () { props.onClose && props.onClose(); },
        style: overlay,
      }, h("div", {
        onClick: function (ev) { ev.stopPropagation(); },
        style: card,
      }, [
        h("div", { style: { fontWeight: 700, marginBottom: 6, fontSize: 15 } },
          "⚠️ 无时间限制 — 第二级免责确认"),
        h("div", { style: { marginBottom: 8, fontSize: 13, lineHeight: 1.6 } }, [
          "你正在选择「无时间限制」的高风险档位授权，它没有 10 分钟的有效期保护。",
        ]),
        h("div", { style: { marginBottom: 10, padding: "10px 12px", fontSize: 13, lineHeight: 1.6,
          border: "1px solid var(--dsw-alias-border-l2,#ccc)", borderRadius: 8,
          background: "var(--dsw-alias-bg-layer-1,rgba(0,0,0,.03))" } }, [
          h("b", {}, "免责声明："),
          "开发者不对「无限时间授权」所导致的 AI 幻觉、AI 自身博弈与冲突所引发的 Token 极大量消耗、以及由此带来的经济代价负任何责任。",
        ]),
        h("div", { style: { fontSize: 12, opacity: 0.85, marginBottom: 8 } },
          dTimeUp ? "阅读期已结束，请确认勾选并输入确认词。" : ("请阅读以上声明，等待 " + dSec + "s…")),
        h("label", { style: { display: "flex", gap: 8, alignItems: "center", margin: "4px 0 10px", fontSize: 13, cursor: "pointer" } },
          h("input", { type: "checkbox", checked: !!d.read, onChange: function () { setD({ ...d, read: !d.read }); } }),
          "我已阅读并承担上述风险"),
        h("label", { style: { display: "flex", gap: 8, alignItems: "center", margin: "4px 0 12px", fontSize: 13 } },
          h("input", { type: "text", value: d.word, placeholder: "输入 ENABLE_MAX 确认",
            style: { padding: "5px 8px", fontSize: 13, borderRadius: 6, border: "1px solid var(--dsw-alias-border-l2,#ccc)" },
            onChange: function (ev) { setD({ ...d, word: ev.target.value }); } })),
        h("div", { style: { display: "flex", gap: 10, justifyContent: "flex-end" } }, [
          h("button", { onClick: function () { setKind(0); }, // 返回主对话框，撤销无限选择
            style: btn }, "返回"),
          h("button", { onClick: function () { props.onClose && props.onClose(); },
            style: btn }, "取消"),
          h("button", {
            disabled: !dReady || d.busy,
            onClick: async function () {
              setD({ ...d, busy: true });
              try {
                const gate = await getHighGate(props.sessionId);
                if (!gate || !gate.challenge) throw new Error("无法获取挑战(challenge)");
                await activateHigh(props.sessionId, props.gear, gate.challenge, gate.noticeVersion, d.word.trim(), undefined, { unlimited: true, disclaimerAccepted: true });
                props.onGranted && props.onGranted();
              } catch (e) {
                setD({ ...d, busy: false, err: String((e && e.message) || e) });
              }
            },
            style: Object.assign({}, btn, { fontWeight: 600 }),
          }, d.busy ? "授权中…" : "我已知悉并开启无限授权"),
        ]),
        h("div", {}, d.err ? h("div", { style: { color: "#b91c1c", fontSize: 12, marginTop: 6 } }, d.err) : null),
      ]));
    }

    // --- main dialog ---
    return h("div", {
      onClick: function () { props.onClose && props.onClose(); },
      style: overlay,
    }, h("div", {
      onClick: function (ev) { ev.stopPropagation(); },
      style: card,
    }, [
      h("div", { style: { fontWeight: 700, marginBottom: 10, fontSize: 16 } },
        "开启「" + (props.gearLabel || props.gear) + "」高风险授权"),
      agree,
      h("label", { style: { display: "flex", gap: 8, alignItems: "center", margin: "6px 0 4px", fontSize: 13, cursor: "pointer" } },
        h("input", { type: "checkbox", checked: !!l.read, onChange: function () { setL({ ...l, read: !l.read }); } }),
        "我已完整阅读以上高风险说明"),
      h("label", { style: { display: "flex", gap: 8, alignItems: "center", margin: "4px 0 4px", fontSize: 13, cursor: "pointer" } },
        h("input", { type: "checkbox", checked: !!l.check, onChange: function () { setL({ ...l, check: !l.check }); } }),
        "我理解可能产生高额费用和大量工具调用"),
      unlimBox,
      h("label", { style: { display: "flex", gap: 8, alignItems: "center", margin: "4px 0 12px", fontSize: 13 } },
        h("input", { type: "text", value: l.word, placeholder: "输入 ENABLE_MAX 确认",
          style: { padding: "5px 8px", fontSize: 13, borderRadius: 6, border: "1px solid var(--dsw-alias-border-l2,#ccc)" },
          onChange: function (ev) { setL({ ...l, word: ev.target.value }); } })),
      h("div", { style: { fontSize: 12, opacity: 0.85, marginBottom: 12 } },
        timeUp
          ? (ready ? "✅ 条件已满足，可启用心智。" : "⏳ 时间已到 — 请勾选「已完整阅读」+ 理解，并输入确认词才能开启")
          : ("等待倒计时：" + remainSec + "s  · 需勾选阅读/理解并输入确认词")),
      h("div", { style: { display: "flex", gap: 10, justifyContent: "flex-end" } }, [
        h("button", { onClick: function () { props.onClose && props.onClose(); },
          style: btn }, "取消"),
        h("button", {
          disabled: !ready || l.busy,
          onClick: async function () {
            // 若勾选了「无时间限制」，按钮实际走无限流程——这里直接进入第二级
            // 警告层，由该层完成真正的授权提交。
            setL({ ...l, busy: true });
            try {
              const gate = await getHighGate(props.sessionId);
              if (!gate || !gate.challenge) throw new Error("无法获取挑战(challenge)");
              if (l.unlimited) {
                // 转到第二级免责层
                setL({ ...l, busy: false });
                setKind(1);
                setD({ word: "", read: false, err: "", busy: false });
                setDStart(0);
                return;
              }
              await activateHigh(props.sessionId, props.gear, gate.challenge, gate.noticeVersion, l.word.trim(), undefined, { unlimited: false });
              props.onGranted && props.onGranted();
            } catch (e) {
              setL({ ...l, busy: false, err: String((e && e.message) || e) });
            }
          },
          style: Object.assign({}, btn, { fontWeight: 600 }),
        }, l.busy ? "授权中…" : "授权并开启"),
        h("div", {}, l.err ? h("div", { style: { color: "#b91c1c", fontSize: 12, marginTop: 6 } }, l.err): null),
      ]),
    ]));
  }

  function GearSelect(props) {
    const s = props.state;
    const [gate, setGate] = React.useState(null); // { gear } pending high-gear consent, or null
    const gearLabelOf = s && s.gears ? s.gears.reduce(function (m, g) { m[g.id] = g.zh; return m; }, {}) : {};
    if (!s) return null;
    if (s.error) {
      return h("span", { title: s.error, style: { fontSize: 12, opacity: 0.6 } }, "🐟");
    }
    const select = h("select", {
      value: s.current || "",
      disabled: s.loading,
      title: s.current === "auto" && s.autoChosen
        ? "MBFGA 全自动 — 本轮实际档位：" + (gearLabelOf[s.autoChosen] || s.autoChosen)
        : t("gearControl", "MBFGA 档位控制"),
      onChange: async function (ev) {
        const gear = ev.target.value;
        if (!gear) return;
        // Full auto is a meta gear, not high-risk: no consent gate needed.
        if (gear === "auto") {
          try {
            const out = await setGear(props.sessionId, gear, undefined);
            if (out && out.ok) props.setSelf({ ...s, current: out.gear, autoChosen: null });
          } catch (e) { console.error("MBFGA set auto failed", e); }
          return;
        }
        // High gears are human-only: route through the consent gate dialog.
        if (HIGH_GEAR_IDS.indexOf(gear) >= 0) {
          setGate({ gear });
          return;
        }
        try {
          const out = await setGear(props.sessionId, gear, undefined);
          if (out && out.ok) props.setSelf({ ...s, current: out.gear, autoChosen: null });
        } catch (e) {
          console.error("MBFGA set failed", e);
        }
      },
      style: {
        fontSize: 11, padding: "1px 4px", borderRadius: 6, maxWidth: 150,
        border: "1px solid var(--dsw-alias-border-l2, #d1d5db)",
        background: "var(--dsw-alias-bg-layer-2, transparent)",
        color: "inherit", cursor: "pointer",
      },
    }, [
      h("option", { key: "", value: "", disabled: true }, "🐟"),
    ].concat((s.gears || []).map(function (g) {
      // In full-auto, show what the agent actually picked this turn.
      const suffix = (g.id === "auto" && s.current === "auto" && s.autoChosen)
        ? " → " + (gearLabelOf[s.autoChosen] || s.autoChosen)
        : "";
      return h("option", { key: g.id, value: g.id }, "🐟 " + g.zh + suffix);
    })));
    const resetBtn = s.current && s.current !== "moderate"
      ? h("button", {
          onClick: async function () {
            try {
              await resetGear(props.sessionId);
              props.setSelf({ ...s, current: null });
            } catch (e) {
              console.error("MBFGA reset failed", e);
            }
          },
          title: "重置为默认档位",
          style: {
            fontSize: 11, border: "none", background: "transparent", color: "inherit",
            cursor: "pointer", opacity: 0.7,
          },
        }, "↺")
      : null;
    const promptBtn = h("button", {
      onClick: async function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        try {
          const out = await getPrompt(props.sessionId);
          props.setSelf({ ...s, promptOpen: !s.promptOpen, promptData: out });
        } catch (e) {
          console.error("MBFGA view prompt failed", e);
          props.setSelf({ ...s, promptOpen: false, promptError: String((e && e.message) || e) });
        }
      },
      title: "查看 MBFGA 往此会话注入的 Prompt 段",
      style: {
        fontSize: 11, border: "none", background: "transparent", color: "inherit",
        cursor: "pointer", opacity: 0.7,
      },
    }, "👁");
    const panel = s.promptOpen
      ? h("div", {
          style: {
            position: "absolute", right: 0, top: "100%", zIndex: 900, marginTop: 4,
            width: "min(62vw, 420px)", maxWidth: "72vw",
            maxHeight: "60vh", overflow: "auto",
            padding: 10, borderRadius: 8, fontFamily: "monospace", fontSize: 11, lineHeight: 1.4,
            whiteSpace: "pre-wrap", wordBreak: "break-word",
            background: "var(--dsw-alias-bg-layer-2, #fff)",
            border: "1px solid var(--dsw-alias-border-l2, #d1d5db)",
            color: "inherit", boxShadow: "0 6px 24px rgba(0,0,0,0.18)",
          },
        }, s.promptError ? ["⚠ " + s.promptError] : h("div", {}, [
          h("div", { style: { fontWeight: 600, marginBottom: 6, whiteSpace: "normal" } },
            "MBFGA 注入的 Prompt 段 — 档位："
            + ((s.promptData && s.promptData.injected && s.promptData.injected.gear) || (s.promptData && s.promptData.gear) || "n/a")
            + ((s.promptData && s.promptData.injected && s.promptData.injected.label) ? " （" + s.promptData.injected.label + "）" : "")),
          h("div", {}, (s.promptData && s.promptData.injected && s.promptData.injected.text)
            ? s.promptData.injected.text
            : "(暂无装配快照 — 在会话里发一条消息触发 prompt 装配后即可查看)"),
        ]))
      : null;
    return h("span", { style: { position: "relative", display: "inline-flex", alignItems: "center", gap: 4 } },
      select, resetBtn, promptBtn, panel,
      gate
        ? h(HighGearConsentDialog, {
            key: gate.gear,
            gear: gate.gear,
            gearLabel: gearLabelOf[gate.gear] || gate.gear,
            sessionId: props.sessionId,
            onClose: function () { setGate(null); },
            onGranted: async function () {
              setGate(null);
              try { const st = await getState(props.sessionId); props.setSelf({ ...s, current: st.gear || s.current }); } catch (e) { /* ignore */ }
            },
          })
        : null);
  }

  // ── KaTeX CJK 回退字体（补 DSH 近期版本丢掉的那一层）────────────────────
  // 事实链（2026-12-26 实测，勿重复验证）：
  //   1) KaTeX 渲染 \text{中文} 时，给每个 CJK 字符的 span 打上 `cjk_fallback` class，
  //      但只在 buildHTML 里加 class，**不定义字体** —— 字体选择交给宿主页面。
  //   2) 官方 katex.min.css 里没有 `.cjk_fallback` 规则（实测 0.18.7 与 0.19.2 均无）。
  //   3) DSH 打包的 app.asar（380MB）里 `cjk_fallback` 出现 0 次 —— 宿主没补这条规则。
  //   4) 于是这些字符继承 `.katex{font:1.21em/1.2 KaTeX_Main,Times New Roman,serif}`；
  //      KaTeX_Main 无 CJK 字形，font-family 也没有中文字体回退链，
  //      浏览器拿不到字形就排成空白 —— 视觉上等同于「LaTeX 没渲染」。
  //   5) 旧版本 DSH 能正常显示中文，说明这层回退曾经存在，近期版本丢了。
  // 这里把它补回来：给 cjk_fallback 一个带中文字体的栈，并加 !important，
  // 避免被 `.katex .textrm{font-family:KaTeX_Main}` 之类更具体的选择器盖掉。
  const KATEX_CJK_STYLE_ID = "mbfga-katex-cjk-fallback";
  const KATEX_CJK_CSS = [
    ".katex .cjk_fallback{",
    'font-family:"Microsoft YaHei","Segoe UI","PingFang SC","Hiragino Sans GB",',
    '"Noto Sans CJK SC","Source Han Sans SC","WenQuanYi Micro Hei",SimSun,sans-serif!important;',
    "font-style:inherit;font-weight:inherit;",
    "}",
  ].join("");

  /** 注入一次 CJK 回退样式；重复调用幂等，DOM 不可用（测试环境）时静默跳过。 */
  function ensureKatexCjkFallback() {
    try {
      if (typeof document === "undefined" || !document.head) return false;
      if (document.getElementById(KATEX_CJK_STYLE_ID)) return true;
      const el = document.createElement("style");
      el.id = KATEX_CJK_STYLE_ID;
      el.textContent = KATEX_CJK_CSS;
      document.head.appendChild(el);
      return true;
    } catch (e) { return false; }
  }

  return {
    inject: ["slots"],
    apply(ctx) {
      // 尽早注入：历史消息滚动上来时就要能显示，不能等第一次渲染公式才补。
      ensureKatexCjkFallback();
      ctx.slots.inject("conversation.session.header.actions", function () {
        return ctx.slots.register({
          name: "conversation.session.header.actions",
          id: "mbfga-gear",
          order: 90,
          inject: function (sessionId) {
            return { sessionId: sessionId == null ? null : String(sessionId) };
          },
        }, function (props) {
          return h(WrappedGearSelect, props);
        });
      });
      // 报废警告浮窗：走 DSH 官方的顶层浮层插槽 shell.overlay。
      // dshmarket 的 update-announcement、skin-center 都注册在这里 —— 它天生全屏可用，
      // 不会被 conversation.session.header.actions 的祖先 transform/overflow 裁剪。
      ctx.slots.inject("shell.overlay", function () {
        return ctx.slots.register(
          { name: "shell.overlay", id: "mbfga-rot-warning" },
          function () { return h(RotOverlayLayer, {}); }
        );
      });
      // Settings-page section: full MBFGA panel (gear management + self-check).
      ctx.slots.inject("settings.section", function () {
        return ctx.slots.register(
          { name: "settings.section", id: "mbfga", order: 95, label: "MBFGA（大鱼吃小鱼 / 档位总控）" },
          function (props) {
            return h(SettingsPanel, props);
          }
        );
      });
    },
  };

  // ── 会话报废风险：轮询 /rot，condemned 时弹窗 ────────────────────────────
  function useRot(sessionId) {
    const st = React.useState(null);
    const state = st[0], setState = st[1];
    React.useEffect(function () {
      let alive = true;
      function pull() {
        getRot(sessionId).then(function (r) {
          if (alive) setState(r && r.current ? Object.assign({}, r.current, { threshold: (r.thresholds && r.thresholds.condemn) || 70 }) : null);
        }).catch(function () {});
      }
      pull();
      const id = setInterval(pull, 3000);
      return function () { alive = false; clearInterval(id); };
    }, [sessionId]);
    return state;
  }

  // ── 会话报废弹窗：血红色 · 强制模态 ────────────────────────────────────
  function rotCauseText(rot) {
    const bits = [];
    if (rot.fakeTurns > 0) {
      const names = [];
      for (const r of (rot.reasons || [])) {
        const m = /\(([^()]*)\)\s*$/.exec(String((r && r.why) || ""));
        if (m) for (const nm of m[1].split(",")) { if (nm && names.indexOf(nm) < 0) names.push(nm); }
      }
      bits.push(rot.fakeTurns + " 次把工具调用写成文本（伪调用）"
        + (names.length ? "，涉及不存在的工具：" + names.slice(0, 6).join("、") : ""));
    }
    if (rot.unknownToolErrors > 0) bits.push(rot.unknownToolErrors + " 次 unknown tool 失败结果");
    return bits.length ? bits.join("；") : "模型伪造了工具调用与工具结果";
  }


  function RotWarningModal(props) {
    // 注意：factory 中部有 return，其后的 top-level const 永不初始化（TDZ）。
    // 样式常量必须定义在组件函数体内。
    const ROT_BTN = { padding: "8px 12px", borderRadius: 8, cursor: "pointer", fontSize: 13,
      background: "#7a0000", color: "#ffdada", border: "1px solid #ff1a1a" };
    const ROT_BTN_PRIMARY = { padding: "8px 14px", borderRadius: 8, cursor: "pointer", fontSize: 13,
      background: "#ff1a1a", color: "#1a0000", border: "1px solid #ff6b6b", fontWeight: 700 };
    const rot = props.rot || {};
    const sid = props.sessionId || "";
    const thr = (typeof rot.threshold === "number") ? rot.threshold : 70;
    const stOpen = React.useState(false);
    const open = stOpen[0], setOpen = stOpen[1];
    const stMsg = React.useState("");
    const msg2 = stMsg[0], setMsg = stMsg[1];
    const cause = rotCauseText(rot);

    function copyText(txt, label) {
      try {
        if (typeof navigator !== "undefined" && navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(txt).then(function () { setMsg("已复制：" + label); },
            function () { setMsg("复制失败，请手动选择文本复制"); });
        } else { setMsg("复制失败，请手动选择文本复制"); }
      } catch (e) { setMsg("复制失败：" + String((e && e.message) || e)); }
    }

    function diagText() {
      const rs = (rot.reasons || []).slice(-6).map(function (x) { return (x.why || "") + " (+" + x.delta + ")"; });
      return "会话ID: " + sid + "\n风险: " + rot.score + "/100（阈值 " + thr + "）\n原因: " + cause
        + "\n伪调用回合: " + (rot.fakeTurns || 0) + " | unknown tool 结果: " + (rot.unknownToolErrors || 0)
        + "\n依据: " + rs.join("; ");
    }

    function openerText() {
      return "请诊断会话 " + sid + " 的灾难性工具调用故障。表现：" + cause + "。风险评分 "
        + rot.score + "/100，已超过安全值 " + thr + "。请读取该会话存档（C:\\Users\\CHINA\\.dsh\\sessions 下含 "
        + sid + " 的目录），找出故障源并给出处置建议。";
    }

    async function doRevive() {
      try {
        const out = await postAction("POST", "rot", { action: "revive", sessionId: sid });
        if (out && out.ok) { setMsg("已恢复该会话（风险分清零）。"); if (props.onRevived) props.onRevived(); }
        else setMsg("恢复失败");
      } catch (e) { setMsg("恢复失败：" + String((e && e.message) || e)); }
    }

    // 全屏警告（原方案）+ 玻璃质感：遮罩铺满、拦交互，卡片居中。
    // 挂载点是 shell.overlay（DSH 顶层浮层插槽），fixed 全屏不会被祖先裁剪。
    const ov = { position: "fixed", left: 0, top: 0, right: 0, bottom: 0, zIndex: 2147483600,
      display: "flex", alignItems: "center", justifyContent: "center",
      padding: 16, boxSizing: "border-box",
      background: "rgba(30,0,0,0.72)",
      backdropFilter: "blur(6px)", WebkitBackdropFilter: "blur(6px)" };
    const cd = {
      background: "rgba(48,0,0,0.86)",
      backdropFilter: "blur(14px)", WebkitBackdropFilter: "blur(14px)",
      color: "#ffdada",
      border: "3px solid #ff1a1a", borderRadius: 14, padding: 22,
      width: "min(700px, 95vw)", maxWidth: "95vw", maxHeight: "90vh", overflow: "auto",
      boxShadow: "0 0 0 4px rgba(255,26,26,.25), 0 14px 60px rgba(0,0,0,.7), inset 0 0 0 1px rgba(255,120,120,0.10)" };
    const para = { fontSize: 14, lineHeight: 1.75, margin: "10px 0 0 0" };
    const strongPrefix = { color: "#ff6b6b", fontWeight: 700 };

    const overlay = h("div", { style: ov, role: "alertdialog", "aria-modal": "true" },
      h("div", { style: cd }, [
        h("div", { key: "t", style: { fontSize: 20, fontWeight: 800, color: "#ff2a2a", lineHeight: 1.5,
          textShadow: "0 0 14px rgba(255,0,0,.55)" } },
          "很抱歉,此对话由于AI幻觉或Prompt投毒导致了难以纠正的灾难性调用问题,MakeBigFishGreatAgain已经终止此对话."),
        h("p", { key: "p1", style: para },
          h("span", { style: strongPrefix }, "发生了什么:"),
          "此对话出现了" + cause + ",经过统计分析,其危险程度已经超过了安全值" + thr
          + ",我们不得不为了您的Token消耗量和使用体验停用对话避免更大的灾难出现."),
        h("p", { key: "p2", style: para },
          h("span", { style: strongPrefix }, "我可以做什么:"),
          "使用新对话诊断当前会话ID:" + sid + ",分析故障源.或者如果事态紧急可以考虑紧停用非必要插件以继续您的任务"),

        h("div", { key: "det", style: { marginTop: 12 } }, [
          h("button", { key: "db", onClick: function () { setOpen(!open); },
            style: Object.assign({}, ROT_BTN, { fontSize: 12 }) }, (open ? "▾ " : "▸ ") + "技术明细"),
          open ? h("pre", { key: "dp", style: { marginTop: 6, padding: 10, borderRadius: 8, fontSize: 11,
            lineHeight: 1.5, whiteSpace: "pre-wrap", wordBreak: "break-word", color: "#ffb3b3",
            background: "rgba(0,0,0,.35)", border: "1px solid #ff1a1a", maxHeight: 220, overflow: "auto" } },
            "risk: " + rot.score + " / 100 (threshold " + thr + ")\n"
            + "fakeTurns: " + (rot.fakeTurns || 0) + "\n"
            + "unknownToolErrors: " + (rot.unknownToolErrors || 0) + "\n"
            + "reasons:\n" + (rot.reasons || []).map(function (x) { return "  +" + x.delta + "  " + x.why; }).join("\n")) : null,
        ]),

        h("div", { key: "btns", style: { marginTop: 14, display: "flex", flexWrap: "wrap", gap: 8 } }, [
          h("button", { key: "b1", style: ROT_BTN, onClick: function () { copyText(diagText(), "诊断文本"); } }, "复制诊断文本"),
          h("button", { key: "b2", style: ROT_BTN, onClick: function () { copyText(openerText(), "新对话开场白"); } }, "复制新对话开场白"),
          h("button", { key: "b3", style: ROT_BTN, onClick: doRevive }, "恢复此会话"),
          h("button", { key: "b4", style: ROT_BTN_PRIMARY, onClick: props.onClose }, "我知道了，去开新会话"),
        ]),
        msg2 ? h("div", { key: "m", style: { marginTop: 8, fontSize: 12, color: "#ffb3b3" } }, msg2) : null,
      ]));
    // 挂载点已经换成 shell.overlay（DSH 顶层浮层插槽），不需要 createPortal 了。
    // 之前 require("react-dom") 必然失败：该模块在 DSH 里的 id 是
    // @deepseek-ai/dsh-client-ui-react，不是 "react-dom"，于是退回被裁剪的 inline 渲染。
    return overlay;
  }

  // ── 豁免期倒计时浮窗：不挡操作、不抢焦点、不覆盖正文 ─────────────────
  // 报废会话被紧急启用后拿到 20 分钟抢救窗口。这段时间不弹大窗（大窗是终止判定
  // 的配套弹窗），只挂一个右下角小卡片倒计时，用户随时能看到还剩多少时间。
  function RotExemptBadge(props) {
    const rot = props.rot || {};
    const remain = typeof rot.exemptRemainingMs === "number" ? rot.exemptRemainingMs : 0;
    // deadline = 收到响应那一刻 + 服务端剩余毫秒，之后本地每秒递减；
    // 下一次轮询（3 秒）重新校准，避免长时间漂移。
    const dl = React.useState(Date.now() + remain);
    const deadline = dl[0], setDeadline = dl[1];
    const tk = React.useState(0);
    const setTick = tk[1];
    React.useEffect(function () {
      setDeadline(Date.now() + remain);
    }, [remain]);
    React.useEffect(function () {
      const id = setInterval(function () { setTick(function (x) { return x + 1; }); }, 1000);
      return function () { clearInterval(id); };
    }, []);
    const left = Math.max(0, deadline - Date.now());
    const mm = Math.floor(left / 60000);
    const ss = Math.floor((left % 60000) / 1000);
    const text = mm + ":" + (ss < 10 ? "0" + ss : String(ss));
    const urgent = left <= 60000;
    // 透明玻璃小卡（照 dsh-whale-widget）：不挡操作、不抢焦点、不覆盖正文，
    // 只占右下角一角；半透明 + 毛玻璃，像贴在壁纸上的一片薄玻璃。
    const box = {
      position: "fixed", right: 16, bottom: 16, zIndex: 2147483400,
      pointerEvents: "auto", minWidth: 168, maxWidth: 240,
      padding: "8px 10px", borderRadius: 10,
      background: urgent ? "rgba(64,0,0,0.62)" : "rgba(40,0,0,0.52)",
      backdropFilter: "blur(10px)", WebkitBackdropFilter: "blur(10px)",
      border: "1px solid " + (urgent ? "rgba(255,90,90,0.75)" : "rgba(255,26,26,0.45)"),
      boxShadow: "0 6px 22px rgba(0,0,0,.35), inset 0 0 0 1px rgba(255,140,140,0.06)",
      color: "#ffdada", fontSize: 11, lineHeight: 1.5, userSelect: "none",
    };
    const head = { fontSize: 10, letterSpacing: ".04em", color: "#ff8f8f", marginBottom: 2 };
    const num = {
      fontSize: 20, fontWeight: 800, letterSpacing: ".02em",
      color: urgent ? "#ff4d4d" : "#ff2a2a",
      textShadow: "0 0 10px rgba(255,0,0,.5)", fontVariantNumeric: "tabular-nums",
    };
    const sub = { fontSize: 10, opacity: 0.85, marginTop: 2 };
    return h("div", { style: box, title: "MBFGA 会话报废豁免期倒计时" }, [
      h("div", { key: "h", style: head }, "MBFGA 会话报废豁免"),
      h("div", { key: "n", style: num }, text),
      h("div", { key: "s", style: sub }, urgent ? "即将重新终止会话" : "到期将重新终止会话"),
    ]);
  }

  // ── shell.overlay 透明浮窗层 ──────────────────────────────────────────
  // 全局轮询 /rot（不带 sessionId，拿全部会话），挑出最新一个 condemned 的会话渲染。
  // 这样浮窗不再依赖 header slot 的 sessionId，也不会被祖先 transform/overflow 裁剪。
  // 注意：factory 中部已经 return，这里之后只能写 function 声明（会被提升）。
  // 任何顶层 let/const 都不会被执行到，组件里碰它必抛 TDZ —— 所以关闭状态放进 useState。

  function useRotAll() {
    const st = React.useState({ condemned: null, exempt: null });
    const state = st[0], setState = st[1];
    React.useEffect(function () {
      let alive = true;
      function pull() {
        fetch("/mbfga/api/rot", { headers: { accept: "application/json" } })
          .then(function (r) { return r.ok ? r.json() : null; })
          .then(function (r) {
            if (!alive || !r) return;
            const items = r.sessions || {};
            const thr = (r.thresholds && r.thresholds.condemn) || 70;
            let cd = null, ex = null;
            for (const k of Object.keys(items)) {
              const v = items[k];
              if (!v) continue;
              const row = Object.assign({}, v, { sessionId: k, threshold: thr });
              if (v.level === "condemned") {
                if (!cd || (v.condemnedAt || 0) > (cd.condemnedAt || 0)) cd = row;
              } else if (v.level === "exempt") {
                if (!ex || (v.condemnedAt || 0) > (ex.condemnedAt || 0)) ex = row;
              }
            }
            setState({ condemned: cd, exempt: ex });
          })
          .catch(function () {});
      }
      pull();
      const id = setInterval(pull, 3000);
      return function () { alive = false; clearInterval(id); };
    }, []);
    return state;
  }

  function RotOverlayLayer() {
    const st = useRotAll();
    // 已关闭的 key 用组件内 state 保存：不能用模块级变量（见上面的 TDZ 说明）。
    const dm = React.useState("");
    const dismissed = dm[0], setDismissed = dm[1];
    const condemned = st && st.condemned ? st.condemned : null;
    const exempt = st && st.exempt ? st.exempt : null;
    const nodes = [];
    if (condemned) {
      const key = String(condemned.sessionId || "") + ":" + String(condemned.condemnedAt || 0) + ":" + String(condemned.revives || 0);
      if (key !== dismissed) {
        const close = function () { setDismissed(key); };
        nodes.push(h(RotWarningModal, {
          key: "warn:" + key,
          rot: condemned,
          sessionId: condemned.sessionId || "",
          onClose: close,
          onRevived: close,
        }));
      }
    }
    if (exempt) {
      nodes.push(h(RotExemptBadge, { key: "exempt:" + String(exempt.sessionId || ""), rot: exempt }));
    }
    if (nodes.length === 0) return null;
    return h(React.Fragment, null, nodes);
  }

  function WrappedGearSelect(props) {
    const sessionId = props.sessionId;
    const gear = useGear(sessionId);
    const state = gear[0], setState = gear[1];
    // Kick off the locale load once, then re-render so t() resolves real strings.
    const loc = React.useState(0);
    const setLoc = loc[1];
    React.useEffect(function () {
      let alive = true;
      loadLocale().then(function () { if (alive) setLoc(function (n) { return n + 1; }); });
      return function () { alive = false; };
    }, []);
    // 会话报废风险轮询 + 弹窗。
    // 去重键用「condemnedAt:revives」而不是单看 condemnedAt —— 豁免期结束后会
    // 二次判定报废，那时 condemnedAt 仍是旧值（分数已冻结），只靠它会让第二次
    // 报废不再弹窗。加 revives 计数后每次启用后的新报废都能重新提示。
    const rot = useRot(sessionId);
    const dismissed = React.useState("");
    const dismissedKey = dismissed[0], setDismissedKey = dismissed[1];
    const modalKey = rot ? (String(rot.condemnedAt || 0) + ":" + String(rot.revives || 0)) : "";
    // 报废弹窗已迁到 shell.overlay（见 RotOverlayLayer）；header 只保留豁免倒计时徽标。
    const rotModal = null;
    // 倒计时已迁到 shell.overlay（见 RotOverlayLayer），此处不再重复挂载，
    // 避免豁免期内右下角叠出两个一模一样的卡片。
    const rotBadge = null;
    return h(React.Fragment, null,
      h(GearSelect, { ...props, state, setSelf: setState }),
      rotBadge, rotModal);
  }

  function useHealth() {
    const st = React.useState({ loading: true });
    const state = st[0], setState = st[1];
    React.useEffect(function () {
      let alive = true;
      getHealth().then(function (h) {
        if (alive) setState({ loading: false, health: h });
      }).catch(function (e) {
        if (alive) setState({ loading: false, error: String((e && e.message) || e) });
      });
      return function () { alive = false; };
    }, []);
    return [state, setState];
  }

  // Session gear manager (with free-form session id input).
  function GearManager() {
    const st = React.useState({ sessionId: "", gears: [], current: null, loading: true });
    const state = st[0], setState = st[1];
    React.useEffect(function () {
      let alive = true;
      getGears().then(function (gears) {
        if (!alive) return;
        getCurrent(state.sessionId || null).then(function (cur) {
          if (!alive) return;
          setState({ ...state, gears, current: cur.gear, loading: false });
        });
      }).catch(function (e) {
        if (alive) setState({ ...state, loading: false, error: String((e && e.message) || e) });
      });
      return function () { alive = false; };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [state.sessionId]);
    const opts = h("option", { key: "", value: "", disabled: true }, "🐟 选择档位");
    const gearOpts = (state.gears || []).map(function (g) {
      return h("option", { key: g.id, value: g.id }, "🐟 " + g.zh);
    });
    const select = h("select", {
      value: state.current || "",
      disabled: state.loading,
      onChange: async function (ev) {
        const gear = ev.target.value;
        if (!gear) return;
        try {
          const out = await setGear(state.sessionId || null, gear, undefined);
          if (out && out.ok) setState({ ...state, current: out.gear });
        } catch (e) { console.error("MBFGA 设置档位失败", e); }
      },
      style: { fontSize: 12, padding: "3px 6px", borderRadius: 6, border: "1px solid var(--dsw-alias-border-l2, #ccc)" },
    }, [opts].concat(gearOpts));
    const input = h("input", {
      placeholder: "会话 id（留空 = 全局默认）…",
      value: state.sessionId,
      onChange: function (ev) { setState({ ...state, sessionId: ev.target.value }); },
      style: { fontSize: 12, padding: "3px 6px", borderRadius: 6, border: "1px solid var(--dsw-alias-border-l2, #ccc)", width: "70%" },
    });
    return h("div", {}, [
      h("div", { style: { marginBottom: 6 } }, "会话档位"),
      input,
      h("div", { style: { display: "flex", alignItems: "center", gap: 8, marginTop: 8 } }, select,
        h("span", { style: { fontSize: 11, opacity: 0.7, color: "inherit" } },
          t("currentGear", "当前档位：") + (state.current || t("defaultLabel", "(默认)")))),
      h("div", { style: { marginTop: 10, display: "flex", gap: 8, alignItems: "center" } },
        h("button", {
          onClick: async function () {
            if (!window.confirm("把【所有】会话的档位覆盖重置为默认档位？")) return;
            try { await postAction("POST", "reset-all", {}); setState({ ...state, current: null, msg: "已全部重置为默认档位。" }); }
            catch (e) { setState({ ...state, err: String((e && e.message) || e) }); }
          },
          style: btnStyle(),
        }, "批量重置所有会话到默认档位"),
        state.msg ? h("span", { style: { fontSize: 11, color: "#2e7d32" } }, state.msg) : null,
        state.err ? h("span", { style: { fontSize: 11, color: "#c62828" } }, state.err) : null),
      h("div", { style: { marginTop: 10, display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" } },
        h("button", {
          onClick: async function () {
            if (!window.confirm("保存全部 MBFGA 运行时状态(档位/授权/计量),供重启后自动恢复？")) return;
            try {
              const d = await postAction("POST", "reload", {});
              setState({ ...state, reloadMsg: (d && d.message) || "已保存,请重启 DSH 生效。" });
            } catch (e) { setState({ ...state, reloadErr: String((e && e.message) || e) }); }
          },
          style: btnStyle(),
        }, "重载宿主(保存状态→重启恢复)"),
        state.reloadMsg ? h("span", { style: { fontSize: 11, color: "#2e7d32" } }, state.reloadMsg) : null,
        state.reloadErr ? h("span", { style: { fontSize: 11, color: "#c62828" } }, state.reloadErr) : null),
    ]);
  }

  // Prompt injection inspector: shows the exact MBFGA section text injected last.
  function PromptInspector() {
    const st = React.useState({ opened: false, data: null, error: null });
    const state = st[0], setState = st[1];
    const btn = h("button", {
      onClick: async function () {
        if (state.opened) { setState({ ...state, opened: false }); return; }
        try {
          const out = await getPrompt(null);
          setState({ opened: true, data: out, error: null });
        } catch (e) { setState({ opened: true, error: String((e && e.message) || e) }); }
      },
      style: { cursor: "pointer", fontSize: 12, padding: "4px 10px", borderRadius: 6, border: "1px solid var(--dsw-alias-border-l2, #ccc)" },
    }, state.opened ? "收起注入段" : "查看 MBFGA 注入的 Prompt 段");
    let body = null;
    if (state.opened) {
      body = h("pre", {
        style: { whiteSpace: "pre-wrap", wordBreak: "break-word", fontSize: 11, lineHeight: 1.5,
          background: "var(--dsw-alias-bg-layer-2, #f7f7f7)", padding: 10, borderRadius: 6,
          border: "1px solid var(--dsw-alias-border-l2, #ddd)", maxHeight: 320, overflow: "auto" },
      }, state.error ? ("⚠ " + state.error)
        : (state.data && state.data.injected && state.data.injected.text)
          ? state.data.injected.text
          : "(暂无装配快照 — 在会话里发一条消息触发 prompt 装配后即可查看)\n档位：" + ((state.data && state.data.gear) || "n/a"));
    }
    return h("div", {}, [btn, body]);
  }

  // Hot master switch + one-click emergency stop. Both take effect on the NEXT
  // prompt assembly — no file edit, no DSH restart.
  function InjectionControl() {
    const st = React.useState({ loading: true });
    const state = st[0], setState = st[1];
    React.useEffect(function () {
      let alive = true;
      getState(null).then(function (s) { if (alive) setState({ loading: false, state: s }); })
        .catch(function (e) { if (alive) setState({ loading: false, error: String((e && e.message) || e) }); });
      return function () { alive = false; };
    }, []);
    if (state.loading) return h("div", {}, "读取注入状态…");
    if (state.error) return h("div", { style: { color: "#c62828" } }, "读取失败：" + state.error);
    const s = state.state;
    const on = !!s.injectionEnabled;
    const apply = function (patch) { setState({ loading: false, state: { ...s, ...patch } }); };
    const toggle = h("button", {
      onClick: async function () {
        try { const out = await setInjection(!on); apply({ injectionEnabled: out.injectionEnabled }); }
        catch (e) { setState({ loading: false, state: s, error: String((e && e.message) || e) }); }
      },
      style: { cursor: "pointer", fontSize: 12, padding: "6px 14px", borderRadius: 6, fontWeight: 600,
        border: "1px solid " + (on ? "#2e7d32" : "#c62828"),
        background: on ? "rgba(46,125,50,0.12)" : "rgba(198,40,40,0.12)", color: "inherit" },
    }, on ? "● 注入已开启（点击关闭）" : "○ 注入已关闭（点击开启）");
    const panic = h("button", {
      onClick: async function () {
        try { const out = await panicInjection(); apply({ injectionEnabled: out.injectionEnabled }); }
        catch (e) { setState({ loading: false, state: s, error: String((e && e.message) || e) }); }
      },
      style: { cursor: "pointer", fontSize: 12, padding: "6px 14px", borderRadius: 6, marginLeft: 8,
        border: "1px solid #c62828", background: "rgba(198,40,40,0.18)", color: "inherit", fontWeight: 600 },
    }, "⛔ 紧急停用注入");
    return h("div", {}, [
      h("div", { style: { display: "flex", alignItems: "center", flexWrap: "wrap", gap: 4 } }, toggle, panic),
      h("div", { style: { fontSize: 11, opacity: 0.75, marginTop: 6 } },
        "开关立即生效（下一次 Prompt 装配），无需重启。关闭后 MBFGA 不向 Prompt 注入任何内容。"),
      s.lastError ? h("div", { style: { fontSize: 11, color: "#c62828", marginTop: 6 } }, "⚠ 最近兜底事件：" + s.lastError) : null,
      h("div", { style: { fontSize: 11, opacity: 0.6, marginTop: 4 } },
        "已跳过装配 " + (s.skips || 0) + " 次 · 装配总数 " + (s.assemblyCount || 0)
        + " · 已热改文案档位 " + (((s.overrides || []).length) ? s.overrides.join("、") : "无")),
    ]);
  }

  // Hot prompt edit: replace one gear's body text at runtime (no restart).
  function OverrideEditor() {
    const st = React.useState({ loading: true, gear: "moderate", text: "", msg: null, gears: [] });
    const state = st[0], setState = st[1];
    React.useEffect(function () {
      let alive = true;
      getGears().then(function (gears) {
        return getState(null).then(function (s) {
          if (alive) setState({ loading: false, gear: "moderate", text: "", msg: null, gears });
        });
      }).catch(function (e) { if (alive) setState({ loading: false, gear: "moderate", text: "", msg: "读取失败：" + String((e && e.message) || e), gears: [] }); });
      return function () { alive = false; };
    }, []);
    if (state.loading) return h("div", {}, "读取档位…");
    const save = async function () {
      try {
        const out = await setOverride(state.gear, state.text);
        setState({ ...state, msg: out.overridden
          ? ("已覆盖「" + state.gear + "」（" + out.length + " 字），下一次装配即生效")
          : ("已恢复「" + state.gear + "」的内置文案") });
      } catch (e) { setState({ ...state, msg: "保存失败：" + String((e && e.message) || e) }); }
    };
    const sel = h("select", {
      value: state.gear,
      onChange: function (ev) { setState({ ...state, gear: ev.target.value, msg: null }); },
      style: { fontSize: 12, padding: "3px 6px", borderRadius: 6, border: "1px solid var(--dsw-alias-border-l2, #ccc)" },
    }, (state.gears || []).map(function (g) { return h("option", { key: g.id, value: g.id }, g.zh + "（" + g.id + "）"); }));
    const ta = h("textarea", {
      value: state.text,
      placeholder: "输入新的档位指令文案；留空并保存 = 恢复该档位的内置文案",
      onChange: function (ev) { setState({ ...state, text: ev.target.value }); },
      style: { width: "100%", minHeight: 90, marginTop: 8, fontSize: 11, fontFamily: "monospace",
        padding: 8, borderRadius: 6, border: "1px solid var(--dsw-alias-border-l2, #ccc)",
        background: "var(--dsw-alias-bg-layer-2, transparent)", color: "inherit", boxSizing: "border-box" },
    });
    const btn = h("button", {
      onClick: save,
      style: { cursor: "pointer", fontSize: 12, padding: "5px 12px", borderRadius: 6, marginTop: 8,
        border: "1px solid var(--dsw-alias-border-l2, #ccc)" },
    }, "保存并热生效");
    return h("div", {}, [sel, ta, h("div", {}, btn),
      state.msg ? h("div", { style: { fontSize: 11, marginTop: 6, opacity: 0.85 } }, state.msg) : null]);
  }

  // 效果计量面板（一会话一记录）——真 usage 优先，缺 usage 用零依赖字符估算。
  // 实时：宿主经 sessionProjections.onChanged 标记 runtime.realtime；面板每秒轻轮询 /meter，
  // 有变化即自动刷新卡片，无需手动点刷新。
  function MeterPanel() {
    const st = React.useState({ loading: true, expanded: {} });
    const state = st[0], setState = st[1];
    const load = function () {
      getMeter().then(function (m) {
        setState(function (prev) {
          // Skip the re-render when the payload is unchanged: a 1s timer that
          // always produces a new state object keeps the settings tree busy.
          try {
            if (prev.meter && JSON.stringify(prev.meter) === JSON.stringify(m)) return prev;
          } catch (e) { /* compare failed: fall through to update */ }
          return { expanded: prev.expanded || {}, loading: false, meter: m };
        });
      }).catch(function (e) {
        setState(function (prev) { return { expanded: prev.expanded || {}, loading: false, error: String((e && e.message) || e) }; });
      });
    };
    React.useEffect(function () {
      load();
      const iv = setInterval(function () { if (!document.hidden) load(); }, 1000); // 1s 轻轮询，仅可见时
      const onVisibility = function () { if (!document.hidden) load(); };
      document.addEventListener("visibilitychange", onVisibility);
      return function () {
        clearInterval(iv);
        document.removeEventListener("visibilitychange", onVisibility);
      };
    }, []);
    if (state.loading) return h("div", { style: { opacity: 0.7, fontSize: 12 } }, "正在读取计量数据…");
    if (state.error) return h("div", { style: { color: "#c62828", fontSize: 12 } }, "计量出错：" + state.error);
    const sum = state.meter && state.meter.summary || {};
    const sids = Object.keys(sum);
    const card = function (sid) {
      const s = sum[sid];
      const p = s.proj || {};
      const outTok = (p.estimatedOutputTokens !== undefined && p.estimatedOutputTokens !== null) ? p.estimatedOutputTokens : s.estTokens;
      const inTok = p.inputTokens || 0;
      const src = p.source || "estimate";
      // 一行一会话
      const head = h("div", { style: { display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", cursor: "pointer" },
        onClick: function () { const ex = Object.assign({}, state.expanded); ex[sid] = !ex[sid]; setState({ ...state, expanded: ex }); } },
        h("span", { style: { fontWeight: 600, maxWidth: 200, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
          title: sid }, "🐟 " + sid.slice(0, 16)),
        h("span", { style: { fontSize: 11, padding: "1px 6px", borderRadius: 4, background: "var(--dsw-alias-bg-layer-1,rgba(0,0,0,0.06))" } }, s.gear || "-"),
        h("span", { style: { fontSize: 11, opacity: 0.7 } },
          s.unlimited ? "【无时限授权】" : (s.consented ? "【已授权】" : "")),
        h("span", { style: { marginLeft: "auto", fontWeight: 700, fontSize: 13 } },
          "≈ " + (typeof outTok === "number" ? outTok.toLocaleString() : "-") + " tokens"),
        (state.expanded[sid] ? " ▾" : " ▸"));
      // 汇总行
      const summaryRow = h("div", { style: { fontSize: 11, opacity: 0.85, marginTop: 4 } },
        "消息数 " + (p.assistantMessages ?? s.assemblies ?? 0) +
        " · 输入 token " + (typeof inTok === "number" ? inTok.toLocaleString() : "0") +
        " · 装配轮次 " + (s.assemblies || 0) +
        " · 注入字符 " + ((s.injectedChars || 0).toLocaleString()) +
        " · 来源 " + (src === "usage" ? "provider 实测" : "字符估算") +
        (p.toolCalls ? " · 工具调用 " + p.toolCalls : ""));
      // 消息级分布（展开时）
      let detail = null;
      if (state.expanded[sid]) {
        const msgs = (p.messages || []).slice().reverse();
        detail = h("div", { style: { marginTop: 6, maxHeight: 220, overflow: "auto", border: "1px solid var(--dsw-alias-border-l2,#e0e0e0)", borderRadius: 6, padding: "4px 8px" } },
          msgs.length ? msgs.map(function (m, i) {
            return h("div", { key: i, style: { fontSize: 11, display: "flex", justifyContent: "space-between", gap: 8, padding: "3px 0", borderBottom: "1px solid #f0f0f0", fontFamily: "monospace" } },
              h("span", {}, new Date(m.at || Date.now()).toISOString().replace("T", " ").slice(11, 19)),
              h("span", {}, "in " + (m.inputTokens ?? 0) + " / out " + (m.outputTokensReal ?? 0)),
              h("span", {}, m.source === "usage" ? "实测" : "~" + (m.estTokens ?? "") + "估算"),
              h("span", {}, (m.chars ?? 0) + " 字符"));
          }) : h("div", { style: { opacity: 0.7 } }, "暂无逐条记录（可能无 usage 且尚未累计）。"));
      }
      return h("div", { key: sid, style: { border: "1px solid var(--dsw-alias-border-l2,#ddd)", borderRadius: 8, padding: "8px 10px", marginBottom: 8, background: "var(--dsw-alias-bg-layer-1,rgba(0,0,0,0.02))" } },
        head, summaryRow, detail);
    };
    const empty = sids.length === 0
      ? h("div", { style: { opacity: 0.7, fontSize: 12, padding: 8 } },
        "暂无记录——在任意会话里发一条消息触发装配后，这里会出现该会话的一张卡片。" +
        (state.meter && state.meter.projRegistered !== false ? "" : "（当前宿主未提供会话投影服务，仅能显示自估）"))
      : null;
    // CoT 抽风监测（动态重锚遥测）：累计抽风密度 + 触发次数，跑久了会在这里显形。
    const cot = state.meter && state.meter.cot;
    const cotBlock = cot ? h("div", { style: { marginTop: 10, border: "1px solid var(--dsw-alias-border-l2,#ddd)", borderRadius: 8, padding: "8px 10px", background: "var(--dsw-alias-bg-layer-1,rgba(0,0,0,0.02))" } }, [
      h("div", { style: { fontSize: 11, fontWeight: 600, marginBottom: 4 } },
        t("cotTitle", "CoT 抽风监测") + " · " + t("cotReanchor", "自动重锚") + " " + (cot.reanchorInjected || 0) + " · " + t("cotPrivAsk", "权限墙提问") + " " + (cot.privAskInjected || 0) + " · " + t("cotReadOnce", "重读拦截") + " " + (cot.readOnceInjected || 0) + "（" + t("cotThreshold", "阈值") + " " + cot.thresholdPer1k + "/k，" + t("cotReadThreshold", "重读阈值") + " " + (cot.readLoopThreshold || 6) + " " + t("cotTimes", "次") + "）"),
      (cot.sessions && cot.sessions.length)
        ? h("table", { style: { width: "100%", borderCollapse: "collapse", fontSize: 11 } }, [
            h("thead", {}, h("tr", {}, ["会话", "累计密度", "怀疑", "两难", "短块抽风", "权限墙", "重读拦截", "窗口密度"].map(function (x) {
              return h("th", { key: x, style: { textAlign: "left", padding: "3px 6px", borderBottom: "1px solid #ddd", opacity: 0.7 } }, x);
            }))),
            h("tbody", {}, cot.sessions.map(function (s) {
              const hot = (s.densityPer1k || 0) >= (cot.thresholdPer1k || 0.8);
              return h("tr", { key: s.session },
                h("td", { style: { padding: "3px 6px" } }, s.session.slice(0, 16)),
                h("td", { style: { padding: "3px 6px", fontWeight: 600, color: hot ? "#c62828" : "inherit" } }, String(s.densityPer1k) + "/k"),
                h("td", { style: { padding: "3px 6px" } }, String(s.doubtHits)),
                h("td", { style: { padding: "3px 6px" } }, String(s.conflictHits)),
                h("td", { style: { padding: "3px 6px" } }, String(s.bursts)),
                h("td", { style: { padding: "3px 6px", color: (s.privAskCount || 0) > 0 ? "#c62828" : "inherit" } }, String(s.privAskCount || 0)),
                h("td", { style: { padding: "3px 6px", color: (s.readOnceInjected || 0) > 0 ? "#ef6c00" : "inherit" } }, String(s.readOnceInjected || 0)),
                h("td", { style: { padding: "3px 6px", opacity: 0.7 } }, String(s.windowDensityPer1k) + "/k"));
            })),
          ])
        : h("div", { style: { fontSize: 11, opacity: 0.7 } }, "暂无 reasoning 遥测（本版本启动后尚未收到 session/event 的助手推理）。"),
    ]) : null;
    return h("div", {}, [
      h("div", { style: { fontSize: 11, marginBottom: 6, display: "flex", alignItems: "center", gap: 8 } },
        h("span", { style: { opacity: 0.75 } }, "说明：优先取 DSH 会话存档中模型上报的真实 token（若 API 返回 usage）；custom/反代 API 不上报时以字符幂近似。真实验数以你 API 账单为准。"),
        (state.meter && state.meter.realtime && state.meter.realtime.changeCount > 0)
          ? h("span", { style: { color: "#2e7d32", fontWeight: 600, fontSize: 11 } }, "● 实时接入中（" + state.meter.realtime.changeCount + " 次变更）")
          : h("span", { style: { color: "#888", fontSize: 11 } }, "○ 等待 session/event 变化…")),
      empty,
      sids.map(card),
      cotBlock,
      h("div", { style: { marginTop: 6 } }, h("button", { onClick: load, style: btnStyle() }, t("refresh", "立即刷新"))),
    ]);
  }

  // 审计追踪（内存 ring 查看/刷新）；导出走 /audit-export 下载 JSONL。
  function AuditPanel() {
    const st = React.useState({ loading: true });
    const state = st[0], setState = st[1];
    React.useEffect(function () {
      getAuditEvents().then(function (d) {
        setState({ loading: false, events: d.events || [], file: d.file || null });
      }).catch(function (e) {
        setState({ loading: false, error: String((e && e.message) || e) });
      });
    }, []);
    if (state.loading) return h("div", { style: { opacity: 0.7, fontSize: 12 } }, "正在读取审计…");
    if (state.error) return h("div", { style: { color: "#c62828", fontSize: 12 } }, "审计出错：" + state.error);
    const rows = (state.events || []).slice().reverse().map(function (ev, i) {
      return h("div", { key: i, style: { fontSize: 11, fontFamily: "monospace", padding: "3px 0", borderBottom: "1px solid #f0f0f0" } },
        new Date(ev.at || Date.now()).toISOString().replace("T", " ").slice(0, 19) + "  " +
        (ev.event || "?") + "  " + (ev.session || "·") + (ev.gear ? " @" + ev.gear : "") + (ev.unlimited ? " [无限]" : ""));
    });
    return h("div", {}, [
      h("div", { style: { fontSize: 11, opacity: 0.75, marginBottom: 6 } },
        "审计事件（内存 ring 最近 " + (state.events || []).length + " 条" + (state.file ? "；落盘文件: " + state.file : "") + "）。高危授权/无限授权/panic 均会记录。"),
      rows.length ? h("div", { style: { maxHeight: 200, overflow: "auto", border: "1px solid var(--dsw-alias-border-l2,#ddd)", borderRadius: 6, padding: "4px 8px" } }, rows)
        : h("div", { style: { opacity: 0.7, fontSize: 12, padding: 6 } }, "暂无审计事件。"),
      h("div", { style: { marginTop: 8, display: "flex", gap: 8 } },
        h("button", { onClick: function () { window.location = "/mbfga/api/audit-export"; }, style: btnStyle() }, "导出 JSONL"),
        h("button", { onClick: function () { window.location.reload(); }, style: btnStyle() }, "刷新")),
    ]);
  }

  // 高风险授权总览：列出已授权/无限授权会话 + 一键撤销全部。
  function ConsentOverview() {
    const st = React.useState({ data: null, msg: "", err: "", confirming: false });
    const state = st[0], setState = st[1];
    const load = function () {
      getMeter().then(function (m) {
        setState({ data: m.summary || {}, msg: "", err: "", confirming: false });
      }).catch(function (e) { setState({ ...state, err: String((e && e.message) || e) }); });
    };
    React.useEffect(function () { load(); }, []);
    if (!state.data) return h("div", { style: { opacity: 0.7, fontSize: 12 } }, state.err ? ("加载失败：" + state.err) : "正在加载授权总览…");
    const rows = Object.keys(state.data).map(function (sid) {
      const s = state.data[sid];
      if (!s.consented) return null;
      return h("div", { key: sid, style: { fontSize: 12, padding: "4px 0", borderBottom: "1px solid #f0f0f0", display: "flex", justifyContent: "space-between", gap: 8 } },
        h("span", { style: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, sid.slice(0, 16)),
        h("span", {}, s.gear + (s.unlimited ? "（无时限）" : "（10min）")));
    }).filter(Boolean);
    const revoke = async function () {
      if (!window.confirm("确定撤销所有会话的高风险/无限授权？")) return;
      setState({ ...state, busy: true });
      try { await postAction("POST", "revoke-all", {}); setState({ ...state, busy: false, msg: "已撤销全部高风险/无限授权。" }); load(); }
      catch (e) { setState({ ...state, busy: false, err: String((e && e.message) || e) }); }
    };
    return h("div", {}, [
      h("div", { style: { fontSize: 11, opacity: 0.75, marginBottom: 6 } }, "当前持有高风险/无限授权会话的清单（来自计量总览）。"),
      rows.length ? h("div", { style: { maxHeight: 180, overflow: "auto", border: "1px solid var(--dsw-alias-border-l2,#ddd)", borderRadius: 6, padding: "4px 8px" } }, rows)
        : h("div", { style: { opacity: 0.7, fontSize: 12, padding: 6 } }, "当前没有授权的会话。"),
      h("div", { style: { marginTop: 8 } }, h("button", { onClick: revoke, disabled: state.busy, style: Object.assign({}, btnStyle(), { color: "#c62828" }) },
        state.busy ? "撤销中…" : "一键撤销全部高风险/无限授权")),
      state.msg ? h("div", { style: { fontSize: 11, color: "#2e7d32", marginTop: 6 } }, state.msg) : null,
      state.err ? h("div", { style: { fontSize: 11, color: "#c62828", marginTop: 6 } }, state.err) : null,
    ]);
  }

  function btnStyle() {
    return { cursor: "pointer", fontSize: 12, padding: "5px 12px", borderRadius: 6, border: "1px solid var(--dsw-alias-border-l2, #ccc)" };
  }

  // ── 报废会话总览（设置页）────────────────────────────────────────────
  // 数据源 GET /mbfga/api/rot：列出所有有过风险分的会话（等级/分数/伪调用次数/
  // unknown tool 次数/最近依据），并支持逐个「恢复」（revive，拿 20 分钟豁免）。
  // rot 状态在宿主内存里，重启 DSH 会清零 —— 这一点在面板上如实标注。
  function RotSessionsPanel() {
    const LEVEL_LABEL = { ok: "正常", warn: "警告", condemned: "已报废", exempt: "豁免中" };
    const LEVEL_COLOR = { ok: "#2e7d32", warn: "#ef6c00", condemned: "#c62828", exempt: "#8e24aa" };
    const LEVEL_RANK = { condemned: 3, exempt: 2, warn: 1, ok: 0 };
    const st = React.useState({ loading: true, rows: [], thresholds: null, error: "" });
    const state = st[0], setState = st[1];
    const busySt = React.useState("");
    const busy = busySt[0], setBusy = busySt[1];
    const msgSt = React.useState("");
    const msg = msgSt[0], setMsg = msgSt[1];

    function load() {
      fetch("/mbfga/api/rot", { headers: { accept: "application/json" } })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (r) {
          if (!r) { setState({ loading: false, rows: [], thresholds: null, error: "GET /rot 无响应" }); return; }
          const items = r.sessions || {};
          const rows = Object.keys(items).map(function (k) {
            return Object.assign({}, items[k] || {}, { sessionId: k });
          }).filter(function (v) { return (v.score || 0) > 0 || v.condemnedAt; });
          rows.sort(function (a, b) {
            const d = (LEVEL_RANK[b.level] || 0) - (LEVEL_RANK[a.level] || 0);
            if (d !== 0) return d;
            return (b.score || 0) - (a.score || 0);
          });
          setState({ loading: false, rows: rows, error: "", thresholds: r.thresholds || null });
        })
        .catch(function (e) {
          setState({ loading: false, rows: [], thresholds: null, error: String((e && e.message) || e) });
        });
    }

    React.useEffect(function () {
      load();
      const id = setInterval(load, 4000);
      return function () { clearInterval(id); };
    }, []);

    async function revive(sid) {
      setBusy(sid);
      try {
        await postAction("POST", "rot", { action: "revive", sessionId: sid });
        setMsg("已恢复 " + sid + "（20 分钟豁免，分数保留）。");
        load();
      } catch (e) {
        setMsg("恢复失败：" + String((e && e.message) || e));
      }
      setBusy("");
    }

    const fmt = function (ms) {
      if (!ms) return "-";
      try { return new Date(ms).toLocaleString(); } catch (e) { return String(ms); }
    };
    const remainMin = function (ms) { return Math.max(0, Math.round((ms - Date.now()) / 60000)); };
    const causes = function (v) {
      const rs = (v.reasons || []).slice(-3).map(function (x) {
        return (x.why || "") + "(+" + (x.delta || 0) + ")";
      });
      return rs.join("；") || "-";
    };

    const counts = { condemned: 0, exempt: 0, warn: 0 };
    for (const v of state.rows) {
      if (counts[v.level] !== undefined) counts[v.level] += 1;
    }
    const thr = state.thresholds || { warn: 30, condemn: 70 };

    const head = h("div", { key: "head", style: { fontSize: 11, opacity: 0.75, marginBottom: 6 } },
      "阈值：警告 " + thr.warn + " / 报废 " + thr.condemn
      + "　·　已报废 " + counts.condemned + "　豁免中 " + counts.exempt + "　警告 " + counts.warn
      + "　·　rot 状态存于宿主内存，重启 DSH 会清零");

    let body;
    if (state.loading) {
      body = h("div", { key: "b", style: { fontSize: 12, padding: 6 } }, "读取中…");
    } else if (state.error) {
      body = h("div", { key: "b", style: { fontSize: 12, color: "#c62828", padding: 6 } }, "读取失败：" + state.error);
    } else if (state.rows.length === 0) {
      body = h("div", { key: "b", style: { fontSize: 12, opacity: 0.7, padding: 6 } }, "没有会话被记过风险分（滚木 / 空气）。");
    } else {
      const trs = state.rows.map(function (v) {
        const lv = v.level || "ok";
        const canRevive = lv === "condemned" || lv === "exempt";
        const note = (lv === "exempt" && v.exemptUntil) ? "（剩余 " + remainMin(v.exemptUntil) + " 分）" : "";
        return h("tr", { key: v.sessionId, style: { borderBottom: "1px solid var(--dsw-alias-border-l2,#eee)" } }, [
          h("td", { key: "sid", style: { padding: "4px 6px", fontFamily: "monospace", fontSize: 11, wordBreak: "break-all" } }, v.sessionId),
          h("td", { key: "lv", style: { padding: "4px 6px", color: LEVEL_COLOR[lv] || "inherit", fontWeight: 700, whiteSpace: "nowrap" } },
            (LEVEL_LABEL[lv] || lv) + note),
          h("td", { key: "sc", style: { padding: "4px 6px", fontWeight: 700, textAlign: "right" } }, String(v.score || 0)),
          h("td", { key: "ft", style: { padding: "4px 6px", textAlign: "right" } }, String(v.fakeTurns || 0)),
          h("td", { key: "ut", style: { padding: "4px 6px", textAlign: "right" } }, String(v.unknownToolErrors || 0)),
          h("td", { key: "rs", style: { padding: "4px 6px", fontSize: 11, opacity: 0.85, maxWidth: 260 } }, causes(v)),
          h("td", { key: "at", style: { padding: "4px 6px", fontSize: 11, opacity: 0.75, whiteSpace: "nowrap" } }, fmt(v.condemnedAt || v.lastAt)),
          h("td", { key: "op", style: { padding: "4px 6px", whiteSpace: "nowrap" } },
            canRevive
              ? h("button", {
                  onClick: function () { revive(v.sessionId); },
                  disabled: busy === v.sessionId,
                  style: Object.assign({}, btnStyle(), { fontSize: 11, padding: "2px 8px" }),
                }, busy === v.sessionId ? "恢复中…" : "恢复")
              : h("span", { style: { fontSize: 11, opacity: 0.5 } }, "-")),
        ]);
      });
      body = h("div", { key: "b", style: { maxHeight: 240, overflow: "auto" } },
        h("table", { style: { borderCollapse: "collapse", width: "100%", fontSize: 12 } }, [
          h("thead", { key: "th" }, h("tr", { style: { textAlign: "left", opacity: 0.7 } }, [
            h("th", { key: "h1", style: { padding: "4px 6px" } }, "会话 ID"),
            h("th", { key: "h2", style: { padding: "4px 6px" } }, "状态"),
            h("th", { key: "h3", style: { padding: "4px 6px" } }, "分数"),
            h("th", { key: "h4", style: { padding: "4px 6px" } }, "伪调用"),
            h("th", { key: "h5", style: { padding: "4px 6px" } }, "unknown"),
            h("th", { key: "h6", style: { padding: "4px 6px" } }, "最近依据"),
            h("th", { key: "h7", style: { padding: "4px 6px" } }, "判定时间"),
            h("th", { key: "h8", style: { padding: "4px 6px" } }, "操作"),
          ])),
          h("tbody", { key: "tb" }, trs),
        ]));
    }

    return h("div", {}, [
      head,
      body,
      h("div", { key: "ops", style: { marginTop: 8, display: "flex", gap: 8, alignItems: "center" } }, [
        h("button", { key: "rf", onClick: load, style: btnStyle() }, "刷新"),
        h("span", { key: "m", style: { fontSize: 11, color: "#2e7d32" } }, msg),
      ]),
    ]);
  }

  // Full panel rendered inside the DSH Settings page under the MBFGA section.
  function SettingsPanel() {
    const healthState = useHealth();
    const health = healthState[0];
    const row = function (label, value, ok) {
      return h("div", { key: label, style: { display: "flex", justifyContent: "space-between", padding: "4px 0", borderBottom: "1px solid var(--dsw-alias-border-l2, #eee)" } },
        h("span", { style: { opacity: 0.7 } }, label),
        h("span", { style: { color: ok === undefined ? "inherit" : ok ? "#2e7d32" : "#c62828", fontWeight: 600 } },
          String(value === undefined ? "-" : value)));
    };
    const section = function (title, children) {
      return h("div", { style: { margin: "12px 0", padding: "12px", borderRadius: 8, border: "1px solid var(--dsw-alias-border-l2, #ddd)" } },
        h("div", { style: { fontWeight: 700, marginBottom: 6 } }, title), children);
    };
    const healthChildren = health.loading ? [ h("div", {}, "正在运行宿主自检…") ]
      : health.error ? [ h("div", { style: { color: "#c62828" } }, "自检出错：" + health.error) ]
      : [
          row("服务", health.health.service),
          row("注入总开关", health.health.injectionEnabled ? "开启" : "已关闭", !!health.health.injectionEnabled),
          row("宿主 Prompt 分区已注册", health.health.sectionRegistered, health.health.sectionRegistered),
          row("工具 mbfga_set_gear 已注册", health.health.toolRegistered, health.health.toolRegistered),
          row("工具被守卫跳过", health.health.toolSkipped, !health.health.toolSkipped),
          row("Web API 服务已注册", health.health.serverRegistered, health.health.serverRegistered),
          row("累计 Prompt 装配次数", health.health.assemblyCount),
          row("因关闭/兜底跳过注入", health.health.skips || 0),
          row("已热改文案档位", (health.health.overrideCount || 0)),
          row("默认档位", health.health.defaultGear),
          row("已覆盖档位的会话数", health.health.sessionGearCount),
          row("已有 Prompt 快照的会话数", health.health.lastInjectionCount),
          row("运行时长", Math.round((health.health.uptimeMs || 0) / 1000) + " 秒"),
        ]
        .concat(health.health.lastError
          ? [ h("div", { key: "err", style: { fontSize: 11, color: "#c62828", marginTop: 6 } }, "⚠ 最近兜底事件：" + health.health.lastError) ]
          : []);
    return h("div", { style: { maxWidth: 680, padding: 8 } }, [
      section("注入总开关 / 紧急停用（热生效）", h(InjectionControl)),
      section("宿主自检", healthChildren),
      section("档位管理", h(GearManager)),
      section("Prompt 注入检查器", h(PromptInspector)),
      section("热改档位文案（无需重启）", h(OverrideEditor)),
      section("高风险/无限授权总览", h(ConsentOverview)),
      section("报废会话总览（rot guard）", h(RotSessionsPanel)),
      section("效果计量面板（先驱估算）", h(MeterPanel)),
      section("审计追踪（ring + JSONL 导出）", h(AuditPanel)),
    ]);
  }
}});