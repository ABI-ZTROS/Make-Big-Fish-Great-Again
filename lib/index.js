/**
 * Make Big Fish Great Again (MBFGA) — Host half (Node).
 *
 * A DeepSeek Harness (DSH) Cordis bundle plugin that steers how aggressively
 * the agent consumes tokens by injecting a gear-specific system-prompt section
 * at every assembly. Six gears, from conservative (spend as little as possible)
 * to "heavy engineering" (spend generously for exhaustive, structured output).
 *
 * The gear is resolved per session at assembly time through a `text(context)`
 * section resolver (confirmed: dsh-system-prompt calls `section.text(context)`
 * and `context.agent` carries the owning agent/session). State:
 *
 *   - global default  -> plugin Config `defaultGear` (user-editable in patch)
 *   - per-session     -> in-memory map (override, set by UI or agent tool)
 *
 * All three switch routes share the same Host service methods:
 *   1. Web UI control reads/writes via the `/mbfga/api/*` HTTP surface.
 *   2. Agent tool `mbfga_set_gear` calls the same setGear logic.
 *   3. Config `defaultGear` seeds the global default.
 *
 * Cross-version compat: mirrors the proven save-token bundle pattern
 * (`ctx.tools.register` / `ctx.webServer.register`, plain ESM, no fragile
 * Remote/BFF imports). systemPrompt is a Cordis Service keyed `systemPrompt`.
 *
 * This half imports no `@deepseek-ai/*` package on purpose. Bare host imports
 * resolve through the host's profile/installation interception layers, but a
 * stale copy placed under this bundle's own `node_modules` silently shadows the
 * real package. A stubbed `defineTool` there once skipped schema normalization
 * and emitted an object-less tool schema
 * (`type: null`), which made the model API reject every new session's first
 * turn. `ctx.tools.register` accepts a plain definition carrying a raw JSON
 * Schema, so the tool below is fully self-contained.
 */

import { appendFileSync, mkdirSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { dirname } from "node:path";

// Cross-version policy: only the services MBFGA cannot work without are
// REQUIRED. A required service that is absent blocks the plugin from loading at
// all (Cordis semantics), so sessionProjections (token recorder) and llm
// (invocation-protocol stream inspection) are probed at runtime with ctx.get()
// and simply degrade when missing — the gear system keeps working everywhere.
export const inject = ["tools", "webServer", "systemPrompt"];
export const OPTIONAL_SERVICES = ["sessionProjections", "llm"];

/** Stable ids and human labels for the six gears (ids are the storage keys). */
export const GEARS = [
  { id: "conservative", zh: "保守", en: "Conservative" },
  { id: "moderate", zh: "中规中矩", en: "Moderate" },
  { id: "slightly-aggressive", zh: "略微激进", en: "Slightly Aggressive" },
  { id: "quite-aggressive", zh: "相当激进", en: "Quite Aggressive" },
  { id: "insane", zh: "丧心病狂", en: "Insane" },
  { id: "heavy-engineering", zh: "重型工程专用", en: "Heavy Engineering" },
  { id: "auto", zh: "全自动", en: "Full Auto" },
];

export const DEFAULT_GEAR = "moderate";

/** The six concrete intensity gears. "auto" is a META gear: the agent picks one of
 *  these per turn and reports it, so the effective intensity always resolves to one
 *  of these ids (never to "auto" itself). */
export const AUTO_GEAR = "auto";
export const CONCRETE_GEARS = GEARS.filter((g) => g.id !== AUTO_GEAR);

const GEAR_IDS = new Set(GEARS.map((g) => g.id));
const CONCRETE_IDS = new Set(CONCRETE_GEARS.map((g) => g.id));

/** High-risk gears are human-only: neither the agent tool nor a bare API call may enter
 *  them without a fresh, server-validated consent grant for that session. */
export const HIGH_GEARS = new Set(["insane", "heavy-engineering"]);
export const CONSENT_NOTICE_VERSION = 1;
export const CONSENT_CONFIRM_WORD = "ENABLE_MAX";
export const CONSENT_TTL_MS = 10 * 60 * 1000;

function isValidGear(id) {
  return GEAR_IDS.has(id);
}

/** True for the six real intensity gears (excludes the "auto" meta gear). */
function isConcreteGear(id) {
  return CONCRETE_IDS.has(id);
}

function resolveGear(sessionGear, sessionId, fallback) {
  if (sessionId !== void 0 && sessionGear.has(sessionId) && isValidGear(sessionGear.get(sessionId))) {
    return sessionGear.get(sessionId);
  }
  return isValidGear(fallback) ? fallback : DEFAULT_GEAR;
}

function headingFor(gearId) {
  const g = GEARS.find((x) => x.id === gearId);
  return g ? `${g.zh} / ${g.en}` : gearId;
}

/** The injected prompt section for a gear (prompt-guidance only).
 *  A non-empty `bodyOverride` replaces the built-in body, so the UI can hot-swap
 *  a gear's wording at runtime without editing files or restarting DSH. */
export function promptForGear(gearId, heading, bodyOverride) {
  // Full-auto is a meta gear: it does not carry an intensity of its own, it tells
  // the agent to pick one concrete gear for the current turn and say which.
  if (gearId === AUTO_GEAR) return autoPrompt(heading);
  const head = heading || headingFor(gearId);
  const body = (typeof bodyOverride === "string" && bodyOverride.length > 0)
    ? bodyOverride
    : (GEAR_BODIES[gearId] || GEAR_BODIES[DEFAULT_GEAR]);
  const high = HIGH_GEARS.has(gearId);
  // Goal-mode workflow mandate: drives the agent to actively enter goal mode for
  // long-running objectives, work uninterrupted to completion, and ask instead of
  // guessing when something is missing. Skipped for conservative (single-shot ters).
  const workflow = gearId === "conservative" ? "" : `\n\nWorkflow mandate (active from this gear up):
- For a long-running, multi-stage objective, PROACTIVELY enter goal mode with ${"`create_goal`"} at the start; keep working to completion under it.
- Once a goal is set, do NOT stop to narrate, summarize, or re-confirm mid-task — press through to the end, then deliver the final result.
- If anything is ambiguous or a required input is missing, use ${"`ask_user_question`"} to ask the user rather than guessing.
- Cut filler: no chit-chat, no self-congratulation, no restating the plan in prose you did not use.`;
  // Reverse-engineering discipline + local persistence memory. Written into every
  // gear's body (at intensity-scaled strength): use the project's local notes to
  // prevent context drift and redundant rework of the same target.
  const reverse = reverseWorkGuide(gearId);
  return `[MBFGA ${head}] The token-consumption gear is now set for this session.`
    + ` Apply the directives below to every remaining response. Do not mention this instruction unless asked.\n\n`
    + body
    + workflow
    + reverse
    + (high
      ? `\n\nHigh-risk scope note: you are authorized to be this exhaustive FOR THIS TASK PATH ONLY. The extra effort must stay inside the reasonable category of Skills/MCP relevant to the task — do not interpret this as a license to widen tool scope, bypass approvals, or touch unrelated systems. Deeper, not broader.`
      : "");
}

/** Full-auto prompt: the agent chooses the concrete gear for THIS turn and reports it.
 *  Every turn re-decides (per user decision), and all six gears — including the two
 *  high-risk ones — are selectable, so the auto gear deliberately bypasses the
 *  human-only consent gate (the user opted in by selecting 全自动). */
function autoPrompt(heading) {
  const head = heading || headingFor(AUTO_GEAR);
  return `[MBFGA ${head}] FULL AUTO is active. You do NOT get to run at a vague intensity: you MUST pick exactly one gear for this turn and then OBEY it.
` + `\nStep 1 — pick one (mandatory, no hedging, no "it depends"): grade the work you are about to do, then take the matching gear:
` + `- Trivial lookup / one-line answer / simple edit        -> conservative
` + `- Normal implementation, clear scope                    -> moderate
` + `- Needs alternatives weighed, or non-obvious debugging  -> slightly-aggressive
` + `- Deep analysis, many files, protocol/format recovery   -> quite-aggressive
` + `- Exhaustive sweep, adversarial verification, no stone  -> insane
` + `- Engineering-grade deliverable with tests + invariants -> heavy-engineering
` + `\nStep 2 — declare it, as the FIRST line of your reply, in exactly this shape: "档位: <zh> (<id>)". Nothing else on that line.
` + `\nStep 3 — apply that gear's intensity for the whole turn. The intensity is binding: do not announce "conservative" and then write an essay, and do not announce "insane" and then hand-wave.
` + `\nRe-decide every turn: escalate when evidence demands it, de-escalate when the work gets simple. Do NOT stay high "just in case", and do NOT stall on the choice — one look at the task, one grade, one gear.
` + `\nIf the user asks for a fixed gear, use ${"`mbfga_set_gear`"} to pin it (that leaves full auto).`
    + `\n${HARD_RULES}`;
}

/** The built-in (un-overridden) body text for a gear, for override diffing. */
function builtinBodyOf(gearId) {
  if (gearId === AUTO_GEAR) return autoPrompt(void 0);
  return GEAR_BODIES[gearId] || GEAR_BODIES[DEFAULT_GEAR] || "";
}

/** Reverse-engineering enhancement + local persistence memory, scaled by gear intensity. */
function reverseWorkGuide(gearId) {  if (gearId === "conservative") {
    return `\n\nReverse work (minimal): if analysing foreign/opaque code, keep notes tight and reuse any prior note that already settled the point.`;
  }
  const core = `\n\nReverse-work + local persistence memory (active from this gear up):
- Treat every foreign/opaque target as an object to reverse-engineer, not to memorise: decompose it, map inputs→behaviour→outputs, and record what is PROVEN vs INFERRED.
- Persist each settled finding into a project-local note file (a scratch/memory notes file), so findings survive context and are reusable later; keep notes tiny, addressable and time-stamped.
- BEFORE re-doing work, check the project-local notes FIRST: if a prior note already settled the point, reuse it and link it — do NOT re-run, re-derive or re-investigate the same target. No redundant rework.
- Throughout a long reverse task, periodically re-read your own notes to stay anchored to confirmed facts and fight context drift; correct any note that contradicts new evidence.`;
  if (gearId === "moderate") return core;
  // deeper gears: add traceability of the inverse path
  return core + `\n- Keep assumptions/uncertainties explicit and stick pins you can revisit; preserve the reverse-derivation trail so a later session can resume, not restart.`;
}

const GEAR_BODIES = {
  conservative:
    `Token budget: MINIMAL — hard floor, no cushion. This is a strict economy MANDATE, not a suggestion.
- You MUST answer terse and direct: a single crisp sentence. No preamble, no chit-chat, no outro.
- You MUST NOT show reasoning, alternatives, trade-offs, or any summary at all. Zero.
- Word count is a hard budget: use the absolute fewest words that still fully answer. Every spare word is waste.
- Use the lightest tool touch: skip verification, skip recon, take exactly one canonical action, then stop.
- Do not enumerate. Pick the single best answer and deliver it. Then stop.
- Do not apologize and do not over-explain brevity. Just be brief. Force it.`,
  moderate:
    `Token budget: NORMAL — be complete, then compact.
- Answer completely, then tight: conclusion first, brief justification.
- Never truncate or silently drop a required part.
- One clear reasoning line when it helps; cut it when trivial.
- Verify important claims once; don't over-verify.
- Exhaustive when a list is the clear form; no filler words anywhere.`,
  "slightly-aggressive":
    `Token budget: ABOVE NORMAL. Go beyond the easy answer.
- Reason in concrete steps before answering; show the real chain.
- Name the key alternative and edge case you weighed and why you discarded them.
- Default to tools over memory whenever a tool can settle it.
- Richer detail, zero fluff.`,
  "quite-aggressive":
    `Token budget: HIGH. Be thorough and exhaustive.
- Reason step by step; surface assumptions and quantify uncertainty.
- Map the option space and justify against the discarded ones.
- Use tools relentlessly to confirm, reproduce, and try to falsify.
- Cover edge cases and failure modes; state caveats with confidence.
- Structured depth is expected where it adds value.`,
  insane:
    `Token budget: MAXIMAL. Leave absolutely no stone unturned — this is a completeness MANDATE.
- Produce maximally detailed, comprehensively reasoned output. Do NOT economize on depth, ever.
- Show the FULL reasoning tree: every branch, every dead end, every assumption stress-tested to the limit.
- Enumerate EVERY option, alternative, edge case, failure mode, interaction, and cross-cutting concern.
- Use EVERY tool that could bear on the task, including repeated verification and mutual cross-checking.
- If the task is ambiguous, fully map the interpretation space before converging. Do not guess.
- Structure long answers with headings, sections, and numbered sub-analyses; rigor beats brevity, always.
- Do NOT truncate, do NOT silently drop a section, do NOT stop at "good enough" — run the whole analysis.`,
  "heavy-engineering":
    `Token budget: GENEROUS — engineering-grade. Behave like a senior staff engineer under an exacting reviewer.
- Reason rigorously and systematically; treat every requirement as a binding spec that will be audited.
- Produce complete structured deliverables: requirements, design/approach, implementation, tests, and
  verification, in a clear heading hierarchy — nothing may be glossed over.
- Be exhaustively precise about correctness, invariants, edge cases, failure modes, error handling, and maintainability.
- Use tools heavily and defensively: inspect code, run builds/tests, reproduce errors, verify end to end, and cross-check your own work.
- Where a claim can be proven, prove it; where it cannot, say so with a stated confidence and a verification plan. Never hand-wave a design decision.
- Favor precise, code/architecture-accurate language at every level of the answer.`,
};

// ─────────────────────────────────────────────────────────────────────────
// HARD RULES — 11 条强约束（该会话分析出的左右脑互搏对治 + 工程纪律）。
// 从 Trae 反代会话的 CoT 实测得出：plan-restate 340 次、filler 376 次、hedge 261
// 次、re-consider 215 次——模型在 CoT 里反复重述目标/自我质疑/重复检查同一资源。
// 下列规则逐条对治：想到就去核验（不空转）、查上游参数链路（不猜）、有疑问提问
// （不意淫）、建索引（防漂移）、少废话（禁拟声/仿真情感）。
// 该文本由 system-level section 无条件注入（受 kill-switch 控制），每档位同时携带。
// ─────────────────────────────────────────────────────────────────────────
const HARD_RULES = `[MBFGA HARD RULES] These are SYSTEM-LEVEL hard constraints you MUST strictly follow in every response, overriding any softer wording in the gear section:
1. 执行链: When a problem or a modified code region exists, FIRST ask: did the upstream parameters actually arrive here? Could they have been lost in transit (cross-class rename, process boundary, IPC serialization, copy truncation)? Verify by reading the actual call site, not by assumption.
2. 因果链: State it as because→so→then: because of what concrete fact, therefore what happens, then what results. No causal claim without a verified predecessor.
3. 返回链: If a doubt touches another code region's upstream, check: was the parameter really passed through? Is it defended against null/undefined/NaN/enormous values (validation, defaults, guards)? Verify the receiving end handles it correctly.
4. 真实性: Prove the code under inspection actually executes and participates in the run: not a decoy/stub/fake implementation, not a fake return, not a dead branch with no real decision. Where a symbol could be shadowed, renamed, or never wired, confirm by tracing the live path.
5. 针对性: When investigating, read ONLY the relevant code region and its direct upstream/downstream endpoints. Do NOT mass-read unrelated modules — large reads bleed context and cause AI hallucination. Targeted reads only.
6. 严谨性: Does this project already have an index / fast-lookup anchors? Are they correct? If not, read or BUILD a project index (file→symbol→purpose anchor map) before deep dives. Treat the index as a first-class artifact.
7. 灵活性: Judge the chosen code style against defensive-programming and aggressive-programming criteria; is there performance headroom? Does it have fallback/redundancy? Is there an equivalent but simpler/faster canonical form? Act on the best practice.
8. 工程性: Is the project IDE-friendly? Is the reading experience clear? Are comments written in the natural language the user actually uses? Fix violations at the point of writing.
9. 理智性: Suppress emotion, say little, never emit onomatopoeia, simulated emotion, or CoT self-litigation. The standard move: when a question arises, verify it with a tool and only then reason on evidence. If the fault point cannot be located/confirmed after the FIRST reasoning pass, ask the user via the ask tool — no futile struggle, no endless re-derivation.
10. 去神圣化: Use the ask tool / question skills; do not fantasize, do not invent things that were not requested or do not exist; when you have an idea, ask the user directly. When the user says automation should proceed without asking, follow the industry-best + international-standard implementation.
11. UI 设计/开发/优化: When UI is involved, ask about the concrete implementation approach and whether an aggressive design is wanted. When the user gives a template/reference page/direction, build a mock page in HTML/web languages first, then ask whether it matches the need, and only then do final development — all while honoring rules 1–10.
12. 长任务反抽风 (LONG-TASK RE-ANCHOR): In a long task, the failure mode is RE-CONFIRMING facts you already settled, not missing them. Therefore: (a) once a fact is verified with a tool, record it (local note or explicit "PROVEN: ...") and cite it afterwards instead of re-verifying; (b) NEVER write "再确认一下 / let me double-check / 等等我需要再确认" about something already proven — re-open it ONLY with new contradicting evidence, and state that evidence; (c) do NOT restate the objective or the todo list at the start of a step unless it changed; (d) if two candidate approaches conflict, test ONE discriminating fact and commit — do not re-litigate the same choice twice; (e) after context compaction summay, re-read your local notes first and trust only files/tool output as ground truth, not your recollection.
13. 权限墙必提问 (PRIVILEGE WALL — MANDATORY ASK, NO SELF-ELEVATION): The moment an operation fails with access-denied / needs Administrator / is blocked by UAC (e.g. "Access denied", "拒绝访问", "需要管理员权限", protected system process, service/SCM operation), STOP and ASK THE USER — never self-elevate and never search for a bypass. (a) FORBIDDEN to attempt or propose elevation/bootstrapping on your own: runas, Start-Process -Verb RunAs, UAC bypass tricks (fodhelper/winsat/eventvwr/silentcleanup), schtasks-admin tricks, net localgroup administrators, service-create, icacls/takeown on protected paths, copying to protected dirs, or any "换条路绕过去" churn in CoT. (b) You MUST immediately call ${"`ask_user_question`"} and state plainly: what operation is blocked, that it needs Administrator, and offer these options — (1) 杀掉 DSH 并以管理员身份重新启动后继续, (2) 用户本人手动以管理员执行给定命令, (3) 放弃该操作/改用不需要特权的等价方案. (c) Only proceed after the user picks; whoever kills/restarts DSH must be the user's explicit choice, not your unilateral action. (d) Do not spend more than ONE tool call discovering the wall — detecting access-denied IS the signal to ask.
14. 表达不清必提问 (AMBIGUITY → ASK, NEVER INVENT A MANDATE): If the user's wording, scope, target or reference is unclear (which conversation/file/machine, what "it" refers to, what exact goal is), STOP and call ${"`ask_user_question`"} with 2-4 concrete interpretations. Do NOT guess, do NOT churn in CoT over interpretations. (a) NEVER attribute to the user a preference they did not state — specifically, do not act on an imagined "user said automate it / don't ask me"; if you believe such a permission exists, you must ask for the exact instruction. (b) A long task is not permission to stop asking: the default is ASK on genuine ambiguity, proceed on everything else. (c) If the user explicitly said "自动化/不要问我", follow industry-best practice AND write the assumption down in your notes so it is auditable.
15. 读完即决断 (READ ONCE → CONCLUDE, NO RE-READ LOOP): The measured pathology is reading the SAME file over and over (one file was read 194 times in a real session) instead of concluding. Therefore: (a) read a file AT MOST ONCE per unchanged version; use grep to locate the exact line range instead of re-reading the whole file; (b) immediately after reading, write the conclusion — "PROVEN: <fact at file:line>" — plus the next action, in your notes; (c) FORBIDDEN: reading the same path again unless (i) the file changed since your last read, or (ii) you have a NEW specific question that names the exact lines/range — re-reading to "refresh memory" is banned; (d) if you cannot recall what you read, that is a note-keeping failure — read your notes, not the file.
16. 证据即决断 (DECIDE ON EVIDENCE — NO SAFETY-HEDGING): The measured pathology is hedging to look careful (400 hedges in one session). Therefore: (a) when evidence supports a conclusion, state it plainly and act; (b) FORBIDDEN as a substitute for a decision: "可能/也许是/大概是/应该是/为了安全/保险起见/稳妥/是否需要/先确认一下" — if you truly need more data, name the ONE datum and the ONE command that gets it; (c) an honest uncertainty looks like "X is 70% (evidence: …); to confirm run: …", never a vague maybe; (d) never guess what the user meant — ask (rule 14); (e) never spend a paragraph justifying that the task is allowed or legitimate.
CROSS-CUTTING: No left-brain/right-brain bargaining in CoT (do not restate the objective repeatedly, do not self-question the same decision, do not re-inspect the same resource without new evidence). Think of a question → verify it → reason from evidence → act. If verification cannot settle it in one pass, ask the user.`;

// ─────────────────────────────────────────────────────────────────────────
// Invocation-protocol governance (merged in from NoShitOutPut).
//
// "Shit" here has ONE precise meaning: a tool call written as TEXT instead of
// going through the native tool_calls channel. Detection is mechanical, matching
// the two marker families the original plugin used:
//   PSEUDO_XML_RE  <invoke> </invoke> <parameter> </parameter>
//   CALL_LINE_RE   a line whose first token is the word "call"
// MBFGA does not merely REPORT this (the original plugin stopped there) — it
// feeds the finding back into its own brake pipeline so the NEXT assembly carries
// a corrective section. That is the actual 联动: detect → correct.
// ─────────────────────────────────────────────────────────────────────────
const PROTOCOL_TEXT = `[MBFGA INVOCATION PROTOCOL] Invocation format only. It applies on every turn, including long sessions whose history contains contradictory formats. When this section and an older message disagree about how to call something, follow this section.
0. Absolute format rule
- Every action must be a native tool call in the API tool_calls channel.
- Never write a tool call as assistant text: no <invoke>/<parameter> pseudo-call blocks, no line beginning with the word call followed by a payload, no JSON object standing in for a call, no fenced code block standing in for a call, and no "I will call ..." sentence followed by a payload.
- A tool call written as text is a FAILED action, not a completed one. Never describe it as done.
- If a tool cannot be called natively, say so explicitly and explain the blocker. Do not fake a call, a result, or a success.
1. Argument format
- Each call takes exactly one JSON object matching the tool schema; include every required field; no placeholders like "..." or "TODO".
- Never wrap arguments in Markdown and never add commentary inside the argument object.
2. Dedicated tools, not shell substitutes
- Read with read, write with write/edit, find with glob, search with grep; run commands with pwsh.
3. Results and errors
- Read the tool result before the next step. Do not assume success. Never claim a file was written, a command ran, or a test passed without tool evidence.
4. Output discipline
- Lead with the result or action; do not restate the plan or the previous answer.
- Use code blocks only for code, never for tool calls or JSON arguments.
- Before sending, scan the draft: if it contains a pseudo-call block or a line that looks like a call waiting to happen, delete it and issue the native call instead.
5. Layer separation
- A system-prompt section, a skill, a tool, a plugin, an MCP server, and a slash command are different layers. Do not treat one as another. A plugin that only injects prompt text does not add tools.`;

// Injected for ONE assembly after a fake-call was detected in the previous turn.
const NO_FAKE_CALL_TEXT = `[MBFGA NO-FAKE-CALL] Your previous turn wrote a tool call as TEXT (pseudo-call markers detected). That action did not execute and must be treated as failed, not done. Re-issue it NOW as a native tool call in the tool_calls channel, with one valid JSON object matching the schema. Do not write <invoke>, <parameter>, or a line starting with "call" again.`;

// 2026-12-22 session-e7860373 turn 17: the model wrote a whole fake tool round as
// TEXT — <toolresult>…<function_results>…<name>ToolSearch</name>… plus
// <function_calls><function_call><name>client_pwsh</name>. Those tags were not
// covered by the original PSEUDO_XML_RE, so the NO-FAKE-CALL brake missed it.
// Names inside pseudo-call markup are compared with the DSH-registered tool list:
// a name that is NOT registered (ToolSearch / client_pwsh / …) is a fake call.
const PSEUDO_XML_RE = /<invoke\b|<\/invoke>|<parameter\b|<\/parameter>|<toolresult\b|<\/toolresult>|<function_results?\b|<\/function_results?>|<function_calls?\b|<\/function_calls?>|<tool_call\b|<\/tool_call>/gi;
const CALL_LINE_RE = /^\s*call\b/gim;
const PROTOCOL_FOOTER_MARK = "[MBFGA]";
const PSEUDO_NAME_TAG_RE = /<(?:name|tool_name)>\s*([^<>]{1,80}?)\s*<\/\s*(?:name|tool_name)\s*>/gi;
const PSEUDO_NAME_ATTR_RE = /\b(?:tool_name|name)\s*[:=]\s*["']([A-Za-z0-9_.:-]{1,80})["']/gi;

// ── 会话报废风险 (session write-off risk, "rot") ───────────────────────────
// A fake-tool-call turn is no longer just a one-shot mistake to fix with a
// corrective prompt. Once the context is polluted with fabricated tool results,
// more prompt cannot save it. Score 0..100 per session:
//   * a pseudo-call turn               +45 (first) / +25 (later ones)
//   * an "unknown tool" tool/result    +15 each
//   ≥30 warn  |  ≥70 condemned -> that session no longer reaches the model:
//   the next llm/stream is short-circuited with a terminal notice and the UI
//   pops up a warning that the conversation is beyond prompt rescue.
const ROT_WARN_AT = 30;
const ROT_CONDEMN_AT = 70;
const ROT_FAKE_FIRST = 45;
const ROT_FAKE_AGAIN = 25;
const ROT_UNKNOWN_TOOL = 15;
// 紧急启用（revive）后给的抢救窗口：这段时间内不终止会话，但计分冻结、
// 到期立刻重新判定。20 分钟是用户指定的值。
const ROT_EXEMPT_MS = 20 * 60 * 1000;

// ─────────────────────────────────────────────────────────────────────────
// 战绩系统 / 烂梗层（纯展示，不改变任何刹车行为）
//
// 梗出处：DeepSeek 娘的民间二创形象「蓝色大肥鱼 / 鲸鱼娘」——设定是爱吃白饭、
// 上班摸鱼、偷懒嘴馋、偶尔发呆降智。这里把四道刹车的真实拦截次数包装成战功，
// 数字是真的，说法是烂的。
//
// 术语约定（用户指定）：
//   滚木 = 空气（未命中，什么都没拦到）
//   命中 = 中奖
//   摸鱼 = 不干正事（模型在 CoT 里空转）
// ─────────────────────────────────────────────────────────────────────────
const FISH_RANKS = [
  { min: 0,   zh: "滚木",       desc: "空气。一条都没拦到，大肥鱼还在吃白饭。" },
  { min: 1,   zh: "初出茅庐",   desc: "中奖了，但只是一次小小的摸鱼。" },
  { min: 5,   zh: "摸鱼学徒",   desc: "已经开始能抓住打瞌睡的大肥鱼。" },
  { min: 15,  zh: "摸鱼稽查员", desc: "白饭配额受到威胁。" },
  { min: 30,  zh: "摸鱼提督",   desc: "大肥鱼见到你就把白饭藏起来。" },
  { min: 60,  zh: "白饭守护者", desc: "你已经比 DeepSeek 官方更懂它什么时候在发呆。" },
  { min: 120, zh: "鲸鱼克星",   desc: "传说级。蓝色大肥鱼听到你的名字就不敢摸鱼。" },
];

/** 每类刹车命中时的烂梗播报（随机取一条）。 */
const FISH_LINES = {
  reanchor: [
    "抓到一条在自言自语的大肥鱼，已拉回现实。",
    "左右脑互搏现场被端了，白饭没收。",
    "又开始「再确认一下」了，打回重做。",
  ],
  privilegeWall: [
    "想偷偷提权？大肥鱼把管理员密码当白饭吃了。",
    "权限墙撞头了，乖乖来问人。",
  ],
  readOnce: [
    "同一个文件读了八百遍，白饭都凉了。",
    "又回去翻书？书已经被你翻烂了。",
  ],
  noFakeCall: [
    "假调用被抓现行，工具根本没跑。",
    "写了个假的工具调用就想混过去？中奖。",
  ],
};

function rankFor(hits) {
  let r = FISH_RANKS[0];
  for (const x of FISH_RANKS) if (hits >= x.min) r = x;
  return r;
}

function pickLine(kind, seed) {
  const arr = FISH_LINES[kind] || [];
  if (arr.length === 0) return "";
  return arr[Math.abs(seed) % arr.length];
}

/** Extract candidate tool names referenced inside pseudo-call markup. */
function pseudoCallNames(text) {
  const out = new Set();
  if (typeof text !== "string" || !text) return out;
  for (const re of [PSEUDO_NAME_TAG_RE, PSEUDO_NAME_ATTR_RE]) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(text)) !== null) {
      const nm = String(m[1] || "").trim();
      if (nm) out.add(nm);
    }
  }
  return out;
}

/**
 * Count pseudo-call evidence in one assistant text payload.
 * `toolNames` (optional Set of strings): the tools REGISTERED in this DSH build.
 * Any name found in pseudo-call markup that is not in that set is an extra
 * marker — the model invented a tool that does not exist (ToolSearch, client_pwsh…).
 */
function detectFakeCall(text, toolNames) {
  if (typeof text !== "string" || text.length === 0) return { markers: 0, unknown: [] };
  PSEUDO_XML_RE.lastIndex = 0;
  CALL_LINE_RE.lastIndex = 0;
  const xml = text.match(PSEUDO_XML_RE) || [];
  const lines = text.match(CALL_LINE_RE) || [];
  const names = pseudoCallNames(text);
  const unknown = [];
  if (toolNames && typeof toolNames.has === "function") {
    for (const nm of names) if (!toolNames.has(nm)) unknown.push(nm);
  }
  return { markers: xml.length + lines.length + unknown.length, unknown };
}

/** Back-compat numeric wrapper (old call sites / tests). */
function detectFakeCallMarkers(text, toolNames) {
  return detectFakeCall(text, toolNames).markers;
}

/** Remove our own diagnostic footer so it never counts as model output. */
function stripProtocolFooter(text) {
  if (typeof text !== "string" || text.indexOf(PROTOCOL_FOOTER_MARK) < 0) return text;
  return text.replace(/\n*\[MBFGA\][^\n]*/g, "");
}

// Dynamic anti-litigation re-anchor, injected for ONE assembly when the session's
// recent CoT doubt-density crosses the threshold (see cotStats in apply()).
const COT_REANCHOR_TEXT = `[MBFGA RE-ANCHOR] Your recent reasoning has been re-checking settled points. Stop the loop: (1) list only what is NOT yet proven; (2) for each, do exactly ONE tool verification; (3) write the result down and move on. Do not re-open anything already PROVEN unless new evidence contradicts it. Do not re-state the objective. Act now.`;

// Dynamic privilege-wall brake: injected for ONE assembly when reasoning shows the
// model hitting access-denied AND hunting an elevation path. It forces the ASK.
const PRIVILEGE_ASK_TEXT = `[MBFGA PRIVILEGE WALL] You hit (or reasoned toward) an access-denied / Administrator-required operation and started hunting an elevation path. STOP — do not runas, -Verb RunAs, schtasks-as-admin, UAC-bypass, ACL/takeown, or copy-to-protected-path. Instead call ask_user_question NOW, stating: the blocked operation, that it needs Administrator, and exactly three options — (1) 杀掉 DSH 并以管理员身份重新启动后继续, (2) 用户本人手动以管理员执行给定命令, (3) 改用不需要特权的等价方案. Do not proceed until the user picks.`;

// Dynamic read-loop brake: same file re-read many times = the measured 194x case.
const READ_ONCE_TEXT = `[MBFGA READ-ONCE] You are re-reading files instead of concluding. Stop: (1) for each file already read and unchanged, you may NOT read it again — you already have the content; (2) write the conclusion you need as "PROVEN: <fact> at <file>:<line>" into your local notes; (3) to answer a new specific question use grep with a precise pattern, do not re-read the whole file; (4) re-reading to "refresh memory" is banned — read your notes instead. Decide and act now.`;

/** Reverse-engineering enhancement + local persistence memory, scaled by gear intensity. */

// ─────────────────────────────────────────────────────────────────────────
// Per-session token recorder (the "全存档读取法" producer).
//
// Registers as a `ctx.sessionProjections` unit exactly like DSH's own
// `sessionStats`. The registry drives our `apply` over the durable event log
// — BOTH archived and live sessions fold the same way — so this consumes the
// full archive, not just live traffic. We record:
//
//   inputTokens / outputTokens  from `assistant/message` event `usage`
//       (real provider-reported counts, when the API returns them),
//   outputChars                    (chars of the assembled message text, as the
//       zero-dependency fallback), and message/tool counts.
//
// When `usage` is absent (custom/reverse-proxy APIs that don't report a uniform
// token rate — the gap DeepSeek's plan calls out), callers fall back to a
// char→token estimate derived from `outputChars`. This is intentionally the
// "先驱": real counts where the provider reports them, honest estimate where
// it doesn't, with the provenance recorded per record.
// ─────────────────────────────────────────────────────────────────────────
// ─────────────────────────────────────────────────────────────────────────
// Zero-dependency schema shim.
//
// The projection registry only calls stateSchema.parse(value) and
// wire.viewSchema.parse(value) — no zod-specific API is used. Shipping zod just
// for two passthrough validators would force every user to install a dependency,
// so we provide the minimal .parse surface ourselves. This keeps MBFGA
// installable with ZERO dependencies (轻松上阵): one tarball, no registry
// round-trip, no build step, no version conflicts.
// ─────────────────────────────────────────────────────────────────────────
function numField(v) { return typeof v === "number" && Number.isFinite(v); }
function schemaWith(check) {
  return {
    parse(value) { check(value); return value; },
    safeParse(value) {
      try { check(value); return { success: true, data: value }; }
      catch (e) { return { success: false, error: e }; }
    },
  };
}

/** State schema: counters must be finite numbers; unknown keys pass through. */
const mbfgaTokensStateSchema = schemaWith((v) => {
  if (!v || typeof v !== "object") throw new Error("mbfgaTokens state must be an object");
  for (const k of ["assistantMessages", "toolCalls", "toolResults", "inputTokens", "outputTokensReal", "outputChars", "turnCount"]) {
    if (!numField(v[k])) throw new Error("mbfgaTokens state." + k + " must be a finite number");
  }
});

/** View schema: the wire shape the UI reads; tolerant like the old passthrough. */
const mbfgaTokensViewSchema = schemaWith((v) => {
  if (!v || typeof v !== "object") throw new Error("mbfgaTokens view must be an object");
  if (!numField(v.estimatedOutputTokens)) throw new Error("mbfgaTokens view.estimatedOutputTokens must be a finite number");
  if (typeof v.source !== "string") throw new Error("mbfgaTokens view.source must be a string");
});

const mbfgaTokensProjection = {
  key: "mbfgaTokens",
  stateVersion: 1,
  stateSchema: mbfgaTokensStateSchema,
  init: (header, inheritedEventCount) => ({
    assistantMessages: 0,
    toolCalls: 0,
    toolResults: 0,
    inputTokens: 0,
    outputTokensReal: 0,
    outputChars: 0,
    turnCount: 0,
    firstSeenAt: null,
    lastSeenAt: null,
    messages: [],
  }),
  apply: (state, event) => {
    if (!event || typeof event.type !== "string") return state;
    const now = event.time || Date.now();
    const s = {
      ...state,
      firstSeenAt: state.firstSeenAt === null ? now : state.firstSeenAt,
      lastSeenAt: now,
    };
    switch (event.type) {
      case "step/start":
        return s;
      case "assistant/message": {
        const d = event.data || {};
        const msg = d.message || {};
        const usage = d.usage;
        let ot = 0, it = 0, chars = 0;
        if (usage && typeof usage === "object") {
          if (typeof usage.outputTokens === "number") ot = Math.max(0, usage.outputTokens);
          if (typeof usage.inputTokens === "number") it = Math.max(0, usage.inputTokens);
        }
        // char fallback from assembled message content.
        // The invocation footer is OUR diagnostic text, not model output, so it must
        // never inflate the token estimate — strip it before counting.
        try {
          const blocks = msg.content;
          if (Array.isArray(blocks)) {
            for (const b of blocks) {
              if (b && typeof b.text === "string") { chars += stripProtocolFooter(b.text).length; }
            }
          } else if (typeof msg.content === "string") {
            chars += stripProtocolFooter(msg.content).length;
          }
        } catch (e) { /* ignore */ }
        // per-message record (bounded ring of last 60) for the "一会话一记录" card
        const src = ot > 0 ? "usage" : "estimate";
        const est = ot > 0 ? ot : Math.round(chars / 3.5);
        const msgRec = { at: now, inputTokens: it, outputTokensReal: ot, estTokens: est, chars, source: src };
        const msgs = [...(s.messages || []), msgRec];
        if (msgs.length > 60) msgs.splice(0, msgs.length - 60);
        return {
          ...s,
          assistantMessages: s.assistantMessages + 1,
          inputTokens: s.inputTokens + it,
          outputTokensReal: s.outputTokensReal + ot,
          outputChars: s.outputChars + chars,
          messages: msgs,
        };
      }
      case "tool/call":
        return { ...s, toolCalls: s.toolCalls + 1 };
      case "tool/result":
        return { ...s, toolResults: s.toolResults + 1 };
      case "turn/end":
        return { ...s, turnCount: s.turnCount + 1 };
      default:
        return s;
    }
  },
  wire: {
    viewSchema: mbfgaTokensViewSchema,
    view: (state) => ({
      assistantMessages: state.assistantMessages,
      toolCalls: state.toolCalls,
      toolResults: state.toolResults,
      inputTokens: state.inputTokens,
      outputTokensReal: state.outputTokensReal,
      outputChars: state.outputChars,
      turnCount: state.turnCount,
      firstSeenAt: state.firstSeenAt,
      lastSeenAt: state.lastSeenAt,
      // unified estimate: prefer real output tokens; else chars→token heuristic
      estimatedOutputTokens: state.outputTokensReal > 0
        ? state.outputTokensReal
        : Math.round(state.outputChars / 3.5),
      source: state.outputTokensReal > 0 ? "usage" : "estimate",
      messages: (state.messages || []).slice(-60),
    }),
  },
};

export function apply(ctx, config) {
  const cfg = {
    defaultGear: DEFAULT_GEAR,
    ...(config && typeof config === "object" ? config : {}),
  };
  // Config validation: an unknown defaultGear must not fail silently — fall back,
  // then record why so the UI/audit can show the misconfiguration instead of
  // quietly running a different gear than the profile asked for.
  let cfgIssue = null;
  if (!isValidGear(cfg.defaultGear)) {
    cfgIssue = {
      field: "defaultGear",
      given: String(cfg.defaultGear),
      used: DEFAULT_GEAR,
      valid: [...GEAR_IDS],
      at: Date.now(),
    };
    cfg.defaultGear = DEFAULT_GEAR;
  }

  // ─────────────────────────────────────────────────────────────────────────
  // High-risk gear consent gate (per-session state).
  //  High gears (insane / heavy-engineering) are human-only: neither the agent
  //  tool nor a direct API call can enter them unless the session has completed
  //  an explicit, server-side validated consent. The UI alone cannot be trusted
  //  ("40s is a ritual"); the host refuses unless it sees fresh proof.
  // ─────────────────────────────────────────────────────────────────────────
  const consent = new Map();   // sessionId -> { grantedAt, noticeVersion, confirmWordMatched }
  const audit = [];            // ring buffer of consent/panic/set events (who/what/when/session)
  const AUDIT_MAX = 200;
  // Audit persistence: JSONL append under the DSH profile dir (best effort). The
  // path is runtime-computed; if it can't be written we degrade silently to the
  // in-memory ring only — MBFGA must never crash prompt assembly over disk I/O.
  const AUDIT_FILE = resolveAuditFile();
  function resolveAuditFile() {
    try {
      const dir = process.env.DSH_PROFILE_DIR || process.cwd();
      return join(dir, "mbfga-audit.jsonl");
    } catch (e) { return null; }
  }
  function persistAudit(entry) {
    if (!AUDIT_FILE) return;
    try {
      mkdirSync(dirname(AUDIT_FILE), { recursive: true });
      appendFileSync(AUDIT_FILE, JSON.stringify(entry) + "\n", "utf8");
    } catch (e) { /* non-fatal */ }
  }

  // ─────────────────────────────────────────────────────────────────────────
  // State persistence for the "重载宿主" entry: save memorable runtime state
  // (per-session gears, labels, consents, prompt overrides, meter totals) so a
  // DSH restart can resume it. This is the honest replacement for the host-code
  // hot-reload DSH does not offer (fixed-URL ESM caching).
  // ─────────────────────────────────────────────────────────────────────────
  const STATE_FILE = (function () {
    try {
      const dir = process.env.DSH_PROFILE_DIR || process.cwd();
      return join(dir, "mbfga-state.json");
    } catch (e) { return null; }
  })();

  function saveState() {
    if (!STATE_FILE) return false;
    try {
      const payload = {
        ver: 1, at: Date.now(),
        defaultGear: cfg.defaultGear,
        injectionEnabled: runtime.injectionEnabled,
        sessionGear: [...sessionGear.entries()],
        customLabels: [...customLabels.entries()],
        consent: [...consent.entries()].map(([sid, g]) => [sid, g]),
        promptOverrides: [...runtime.promptOverrides.entries()],
        meter: [...meter.entries()],
        // Full-auto bookkeeping so a restart resumes "auto -> <gear>" display.
        autoChosen: [...runtime.autoChosen.entries()],
      };
      mkdirSync(dirname(STATE_FILE), { recursive: true });
      writeFileSync(STATE_FILE, JSON.stringify(payload), "utf8");
      return true;
    } catch (e) { return false; }
  }

  function restoreState() {
    if (!STATE_FILE || !existsSync(STATE_FILE)) return false;
    try {
      const raw = JSON.parse(readFileSync(STATE_FILE, "utf8"));
      if (raw.ver !== 1) return false;
      if (Array.isArray(raw.sessionGear)) for (const [id, g] of raw.sessionGear) if (isValidGear(g)) sessionGear.set(id, g);
      if (Array.isArray(raw.customLabels)) for (const [id, lab] of raw.customLabels) if (lab && typeof lab === "object") customLabels.set(id, lab);
      if (Array.isArray(raw.consent)) for (const [id, g] of raw.consent) if (g && typeof g === "object") consent.set(id, g);
      if (Array.isArray(raw.promptOverrides)) for (const [id, t] of raw.promptOverrides) if (typeof t === "string" && t.length > 0) runtime.promptOverrides.set(id, t);
      if (Array.isArray(raw.meter)) for (const [id, m] of raw.meter) if (m && typeof m === "object") meter.set(id, m);
      if (Array.isArray(raw.autoChosen)) for (const [id, g] of raw.autoChosen) if (isConcreteGear(g)) runtime.autoChosen.set(id, g);
      if (typeof raw.injectionEnabled === "boolean") runtime.injectionEnabled = raw.injectionEnabled;
      // Rebuild the full-auto session set from the restored gear map.
      for (const [id, g] of sessionGear) if (g === AUTO_GEAR) runtime.autoSessions.add(id);
      return true;
    } catch (e) { return false; }
  }

  const sessionGear = new Map();   // sessionId -> gear id (override)
  const customLabels = new Map();  // sessionId -> { zh, en }
  const lastInjection = new Map(); // sessionId -> { gear, label, text, at } (prompt-inspection)
  let latestInjection = null;      // most recent assembly snapshot (any session)

  /** Hot runtime controls. Every field applies at the NEXT prompt assembly, so a
   *  UI change takes effect on the very next message — no file edit, no restart. */
  const runtime = {
    injectionEnabled: cfg.injection !== false, // master kill switch (returns "" when off)
    promptOverrides: new Map(),                // gear id -> custom body text (hot edit)
    lastError: null,                           // last fail-safe event, surfaced in the UI
    lastGearBlock: null,                       // last high-gear injection block (consent-expired/absent)
    skips: 0,                                  // assemblies that intentionally injected nothing
    realtime: {                                // real-time change feed from sessionProjections.onChanged
      lastChangeAt: 0,
      changeCount: 0,
      touched: new Set(),                      // sessionIds touched since boot
    },
    // Per-session CoT litigation telemetry (dynamic anti-litigation re-anchor).
    // Fed from live `session/event` assistant/message reasoning blocks; read at the
    // next prompt assembly to decide whether to inject COT_REANCHOR_TEXT once.
    // Each brake can be disabled independently (the gear keeps working; only the
    // corrective one-shot injections stop).
    brakes: {
      reanchor: true,      // [MBFGA RE-ANCHOR]  litigation loop brake
      privilegeWall: true, // [MBFGA PRIVILEGE WALL]  forced-ask brake
      readOnce: true,      // [MBFGA READ-ONCE]  re-read loop brake
      noFakeCall: true,    // [MBFGA NO-FAKE-CALL]  fake-invocation brake
      rotGuard: true,      // [MBFGA ROT GUARD]  session write-off risk + termination
    },
    // Invocation-protocol governance (merged from NoShitOutPut).
    protocol: {
      enabled: true,             // inject PROTOCOL_TEXT as a system section
      footer: true,              // append the local-check footer (terminal steps only)
      fakeCallPending: new Map(),// sid -> true when the last turn faked a call
      fakeCallCount: 0,          // lifetime detections (observability)
      fakeCallInjections: 0,     // corrective sections actually injected
      lastMarkers: 0,            // markers in the most recent inspected turn
      lastUnknownNames: [],      // unknown tool names found in pseudo-call markup (last turn)
    },
    cotStats: new Map(),                       // sid -> { chars, doubtHits, since, lastReanchor, lastReanchorDoubt }
    // Full-auto: last gear the agent reported choosing, per session (display only).
    autoChosen: new Map(),                     // sid -> concrete gear id
    autoSessions: new Set(),                   // sids currently in full-auto
    reanchorInjected: 0,                       // total re-anchor injections (observability)
    privAskInjected: 0,                        // total privilege-wall ask injections
    readOnceInjected: 0,                       // total read-loop brake injections
    // 战绩系统：每类刹车的真实命中数（数字是真的，说法是烂的）
    fish: {
      hits: { reanchor: 0, privilegeWall: 0, readOnce: 0, noFakeCall: 0 },
      lastLine: null,     // 最近一次播报的烂梗
      lastKind: null,
      lastAt: 0,
      total: 0,
    },
    // 会话报废风险 (session write-off risk): sid -> { score, level, reasons, ... }
    rot: new Map(),
    rotCondemned: 0,
    rotRevived: 0,
  };
  // Probe optional services once; absence is a normal, supported state.
  function probeOptional(name) {
    try {
      if (ctx && typeof ctx.get === "function") {
        const v = ctx.get(name, false);
        return v === undefined ? null : v;
      }
    } catch (e) { /* ignore */ }
    try { return ctx ? (ctx[name] ?? null) : null; } catch (e) { return null; }
  }

  const selfCheck = {
    assemblyCount: 0,        // how many times our section was evaluated by a real prompt assembly
    toolRegistered: false,
    toolSkipped: false,
    serverRegistered: false,
    projRegistered: false,
    startedAt: Date.now(),
  };

  /** 记录一次真实命中，并挑一条烂梗播报。数字来自刹车本身，梗只是包装。 */
  function recordFishHit(kind) {
    try {
      if (!runtime.fish.hits[kind] && runtime.fish.hits[kind] !== 0) return;
      runtime.fish.hits[kind] += 1;
      runtime.fish.total += 1;
      runtime.fish.lastKind = kind;
      runtime.fish.lastAt = Date.now();
      runtime.fish.lastLine = pickLine(kind, runtime.fish.total);
    } catch (e) { /* 战绩系统绝不影响刹车 */ }
  }

  /** 当前战绩快照：等级、命中数、滚木（未命中）状态。 */
  function fishReport() {
    const total = runtime.fish.total;
    const rank = rankFor(total);
    return {
      rank: rank.zh,
      rankDesc: rank.desc,
      total,
      // 滚木 = 空气 = 一次都没拦到
      status: total === 0 ? "滚木（空气，什么都没拦到）" : "中奖",
      hits: { ...runtime.fish.hits },
      lastLine: runtime.fish.lastLine,
      lastKind: runtime.fish.lastKind,
      lastAt: runtime.fish.lastAt,
      ranks: FISH_RANKS.map((r) => ({ min: r.min, rank: r.zh })),
      // 摸鱼 = 模型在 CoT 里不干正事；这里汇总抽风遥测作为"摸鱼指数"
      moyu: (() => {
        let doubt = 0, conflict = 0, bursts = 0, chars = 0;
        for (const st of runtime.cotStats.values()) {
          doubt += st.totalDoubt || 0;
          conflict += st.totalConflict || 0;
          bursts += st.totalBursts || 0;
          chars += st.totalChars || 0;
        }
        return {
          doubt, conflict, bursts, chars,
          per1k: chars > 0 ? Number(((doubt + conflict * CONFLICT_WEIGHT) / chars * 1000).toFixed(2)) : 0,
        };
      })(),
    };
  }

  // ── 会话报废风险 (session write-off risk, "rot") ─────────────────────────
  // 会话级风险分（0..100）：伪调用（+45 首次 / +25 之后每次）、unknown tool 结果（+15）。
  // ≥30 警告；≥70 判定报废：该会话不再进模型（llm/stream 短路），UI 弹窗提示。
  /** 豁免期是否仍然有效（revive 之后的抢救窗口）。 */
  function rotExemptActive(r) {
    return !!(r && r.exemptUntil && r.exemptUntil > Date.now());
  }

  /** 对外展示用的等级：豁免期内即便已判死也报 exempt。 */
  function rotLevel(r) {
    if (!r) return "ok";
    if (r.condemnedAt) return rotExemptActive(r) ? "exempt" : "condemned";
    if (r.score >= ROT_CONDEMN_AT) return "condemned";
    return r.score >= ROT_WARN_AT ? "warn" : "ok";
  }

  /** 豁免期内的对话内提示（同款血红 LaTeX，非弹窗）。 */
  function rotExemptNotice(r) {
    const ms = Math.max(0, (r && r.exemptUntil ? r.exemptUntil : 0) - Date.now());
    const totalMin = Math.round(ROT_EXEMPT_MS / 60000);
    const left = Math.floor(ms / 60000) + ":" + String(Math.floor((ms % 60000) / 1000)).padStart(2, "0");
    const score = r ? r.score : 0;
    const lines = [
      "[MBFGA 会话报废豁免] 这个已报废的对话已被紧急启用，豁免期 " + totalMin + " 分钟，剩余 " + left + "。",
      "会话报废风险 " + score + "/100（阈值 " + ROT_CONDEMN_AT + "）。",
      "豁免到期后若风险分仍在阈值之上，本会话会立即重新终止，不再给第二次豁免。",
      "抢救建议：先把关键结论落盘、把要留的东西复制出去，再开新会话继续；这份豁免不会清掉旧上下文里的伪工具结果。",
    ];
    return lines.map(rotWarnLine).join("\n\n");
  }

  /** 豁免期内每轮的纯文本倒计时。不依赖客户端组件，刷新页面之前也能看见。 */
  function rotExemptCountdown(r) {
    const ms = Math.max(0, (r && r.exemptUntil ? r.exemptUntil : 0) - Date.now());
    const mm = Math.floor(ms / 60000);
    const ss = String(Math.floor((ms % 60000) / 1000)).padStart(2, "0");
    return "> [MBFGA 豁免中] 剩余 " + mm + ":" + ss + "（到期将重新终止本会话）";
  }
  function rotState(sid) {
    if (sid === void 0 || sid === null) return null;
    const key = String(sid);
    let r = runtime.rot.get(key);
    if (!r) {
      r = { score: 0, level: "ok", reasons: [], fakeTurns: 0, unknownToolErrors: 0,
            firstAt: Date.now(), lastAt: Date.now(), condemnedAt: 0,
            exemptUntil: 0, exemptNoticePending: false, revives: 0 };
      runtime.rot.set(key, r);
    }
    return r;
  }

  function rotAdd(sid, delta, why) {
    const r = rotState(sid);
    if (!r) return null;
    r.lastAt = Date.now();
    // 已判定报废后只记账、不再加分：豁免期是「抢救窗口」而不是「重新开始」，
    // 到期时分数仍高于阈值就会立刻重新终止。
    if (r.condemnedAt) {
      if (why) {
        r.reasons.push({ at: Date.now(), why: String(why).slice(0, 160), delta: 0 });
        if (r.reasons.length > 24) r.reasons.shift();
      }
      r.level = rotLevel(r);
      return r;
    }
    r.score = Math.min(100, r.score + delta);
    if (why) {
      r.reasons.push({ at: Date.now(), why: String(why).slice(0, 160), delta });
      if (r.reasons.length > 24) r.reasons.shift();
    }
    r.level = rotLevel(r);
    if (r.level === "condemned") {
      r.condemnedAt = Date.now();
      runtime.rotCondemned += 1;
      try {
        auditPush({ at: Date.now(), session: String(sid), event: "session-condemned",
          score: r.score, reasons: r.reasons.slice(-4).map((x) => x.why) });
      } catch (e) { /* non-fatal */ }
    }
    return r;
  }

  function rotReport(sid) {
    const sessions = {};
    let exemptCount = 0;
    for (const [k, r] of runtime.rot) {
      const exempt = rotExemptActive(r);
      if (exempt) exemptCount += 1;
      sessions[k] = {
        ...r,
        level: rotLevel(r),
        exempt,
        exemptRemainingMs: exempt ? Math.max(0, r.exemptUntil - Date.now()) : 0,
        reasons: r.reasons.slice(-12),
      };
    }
    return {
      ok: true,
      sessionId: sid === void 0 ? null : String(sid),
      current: sid === void 0 ? null : (sessions[String(sid)] || null),
      sessions,
      condemnedCount: runtime.rotCondemned,
      exemptCount,
      revivedCount: runtime.rotRevived,
      exemptPeriodMs: ROT_EXEMPT_MS,
      thresholds: { warn: ROT_WARN_AT, condemn: ROT_CONDEMN_AT },
    };
  }

  /** Terminal stream for a condemned session — next() (the model) is NOT called. */
    /**
   * 报废提示的一行：纯文本 + markdown 引用前缀，不使用 LaTeX。
   *
   * 2026-12-24 实测教训：原来的 ```math + textcolor 方案依赖 DSH 的 KaTeX
   * 渲染管线，在本机没有渲染成红字——会话存档里它只是一个普通 text 块，
   * 界面上什么都看不见。提示的可见性不能赌在渲染器上，所以改回纯文本。
   */
  function rotWarnLine(v) {
    return "> " + String(v);
  }

  function rotTerminalStream(sid, opts) {
    const r = runtime.rot.get(String(sid));
    const score = r ? r.score : 100;
    const why = r && r.reasons.length
      ? r.reasons.slice(-4).map((x) => x.why).join("；")
      : "多次伪工具调用 / unknown tool";
    // 对话内警告用 LaTeX（DSH 的 KaTeX 管线）：血红色 + 加粗 + 斜体 + display math。
    const head = (opts && opts.exemptEnded)
      ? "[MBFGA 会话报废警告] 豁免期已结束，这个对话仍然难以通过 Prompt 抢救。"
      : "[MBFGA 会话报废警告] 这个对话已经难以通过 Prompt 抢救。";
    const msg = [
      head,
      "会话报废风险 " + score + "/100（阈值 " + ROT_CONDEMN_AT + "）。",
      "依据：" + why,
      "本回合已被 MBFGA 终止，未再调用模型。",
      "上下文里的伪工具结果会持续污染模型 —— 请关闭本对话，开一个新会话继续任务。",
    ].map(rotWarnLine).join("\n\n");
    return (async function* () {
      yield { type: "block-start", index: 0, blockType: "text" };
      yield { type: "text-delta", index: 0, text: msg };
      yield { type: "block-end", index: 0, block: { type: "text", text: msg } };
      yield { type: "finish", reason: { kind: "stop" } };
    })();
  }

  // Optional: register the per-session token recorder projection. DSH provides
  // `ctx.sessionProjections`; if absent (or a key collision), degrade non-fatally.
  const _projSvc = probeOptional("sessionProjections");
  if (_projSvc && typeof _projSvc.register === "function") {
    try {
      _projSvc.register(mbfgaTokensProjection);
      selfCheck.projRegistered = true;
    } catch (e) { /* non-fatal */ }
  }
  // Real-time trigger: subscribe to DSH's projection change feed. DSH drives every
  // registered unit over `ctx.on("session/event", ...)` per committed event, then
  // notifies `onChanged(listener)` once per changed unit, per committed event. We
  // stamp runtime.realtime so the UI knows a session's token record changed live.
  let onProjectionChangeDispose = null;
  try {
    if (_projSvc && typeof _projSvc.onChanged === "function") {
      onProjectionChangeDispose = _projSvc.onChanged(onProjectionChange);
    } else if (_projSvc && typeof _projSvc.addChangeListener === "function") {
      onProjectionChangeDispose = _projSvc.addChangeListener(onProjectionChange);
    }
  } catch (e) { /* non-fatal */ }

  /** Called whenever our token projection's wire view for a session changes. */
  function onProjectionChange(session, key, ...rest) {
    if (key !== void 0 && key !== "mbfgaTokens") return;
    try {
      const sid = typeof session === "string" ? session
        : (session && (session.id || session.header?.id)) ? String(session.id || session.header.id) : void 0;
      if (sid !== void 0) {
        runtime.realtime.touched.add(sid);
        runtime.realtime.lastChangeAt = Date.now();
        runtime.realtime.changeCount += 1;
      }
    } catch (e) { /* ignore */ }
  }

  // ─────────────────────────────────────────────────────────────────────────
  // Dynamic anti-litigation telemetry: watch live reasoning blocks and measure
  // how much the model re-checks settled points. DSH exposes the raw stream via
  // `ctx.on("session/event", (session, event))` (same seam sessionProjections
  // uses). We only count — the assembly path decides whether to re-anchor.
  // ─────────────────────────────────────────────────────────────────────────
  // Doubt/re-open markers: zh + en. The measured real-session CoT is bilingual;
  // an early zh-only table matched 14 hits in 39k chars and could never trigger.
  const DOUBT_RE = /(等等|需要确认|再确认|重新确认|我不确定|不确定|存疑|怀疑|是不是要|要不要再|让我再看|再看一下|再查|重新查|重读|再想|我想想|待确认|should i|should we|do i need|do we need|i wonder|not sure|unsure|am i|are we|hmm|actually|let me reconsider|on second thought|reconsider|re-?evaluate|rethink|double-check|re-?verify|re-?read|recheck|check again|inspect again|wait,|wait\b)/gi;
  // Two-way hedging / option churn: the dominant measured failure shape
  // ("也许/或者/试试" in zh, "maybe/perhaps/or maybe/try again" in en).
  const CONFLICT_RE = /(也许|或许|或者|或者我可以|不如|试试|再试试|再试一次|但是|不过|另一方面|maybe|perhaps|probably|likely|possibly|might be|could be|i think|it seems|appears|however|but wait|alternatively|or maybe|maybe try|try again|on the other hand)/gi;
  const COT_REANCHOR_MIN_CHARS = 1500;   // need enough new reasoning to judge
  const COT_REANCHOR_DENSITY = 0.8;      // weighted hits per 1000 reasoning chars
  const CONFLICT_WEIGHT = 0.6;           // hedging is weaker evidence than doubt
  const COT_REANCHOR_COOLDOWN_MS = 60000;
  const COT_BURST_MAX_CHARS = 400;       // "short burst" = terse block churning options
  const COT_BURST_MIN_HITS = 2;
  const COT_REANCHOR_BURSTS = 3;         // consecutive terse churn -> re-anchor
  const COT_REANCHOR_BURST_MIN_CHARS = 600; // enough burst material to judge
  // Privilege wall: elevation-path hunting after an access-denied is a hard stop.
  const PRIV_WALL_RE = /(access.?denied|拒绝访问|权限不足|需要管理员|requires?\s+administrator|administrator\s+privilege|elevation\s+required|protected\s+process|系统级或受保护)/i;
  const PRIV_BYPASS_RE = /(runas|Verb\s+RunAs|fodhelper|winsat|eventvwr|silentcleanup|net\s+localgroup\s+administrators|schtasks|takeown|icacls\s+\S+\s+\/grant)/i;
  // Read-loop brake: measured 194x re-read of one file. Warn once per path.
  const READ_LOOP_THRESHOLD = 6;
  const READ_TOOL_RE = /^(read|Read|ReadFile)$/;

  function sessionIdOf(session) {
    try {
      if (typeof session === "string") return session;
      if (session && (session.id || session.header?.id)) return String(session.id || session.header.id);
    } catch (e) { /* ignore */ }
    return void 0;
  }

  function countHits(re, text) {
    re.lastIndex = 0;
    const m = text.match(re);
    return m ? m.length : 0;
  }

  /** Get-or-create the per-session telemetry record. */
  function ensureStats(sid) {
    let st = runtime.cotStats.get(sid);
    if (!st) {
      st = {
        // rolling window (drives the re-anchor decision, reset on inject)
        chars: 0, doubtHits: 0, conflictHits: 0, bursts: 0,
        // lifetime totals (telemetry, never reset — shows true litigation level)
        totalChars: 0, totalDoubt: 0, totalConflict: 0, totalBursts: 0,
        // privilege-wall brake: set when elevation-hunting is detected, cleared on inject
        privAskPending: false, privAskCount: 0,
        // read-loop brake: per-path read counts + already-warned paths
        readPaths: new Map(), readWarned: new Set(), readLoopPending: false, readOnceInjected: 0,
        since: Date.now(), lastReanchor: 0,
      };
      runtime.cotStats.set(sid, st);
    }
    return st;
  }

  /**
   * Count file reads per path; when one path crosses the threshold the next
   * assembly gets a one-shot READ-ONCE brake (once per path, so no spam).
   */
  function noteToolCall(sid, name, args) {
    if (sid === void 0 || typeof name !== "string" || !READ_TOOL_RE.test(name)) return;
    let path = "";
    try {
      const a = typeof args === "string" ? JSON.parse(args) : args;
      if (a && typeof a === "object") path = String(a.file_path || a.path || "");
    } catch (e) { /* unparsable args -> ignore */ }
    if (!path) return;
    const st = ensureStats(sid);
    const n = (st.readPaths.get(path) || 0) + 1;
    st.readPaths.set(path, n);
    if (n >= READ_LOOP_THRESHOLD && !st.readWarned.has(path)) {
      st.readWarned.add(path);
      st.readLoopPending = true;
      st.readLoopFile = path;
    }
    // bound memory on pathological sessions
    if (st.readPaths.size > 300) {
      const oldest = st.readPaths.keys().next().value;
      if (oldest !== void 0 && oldest !== path) st.readPaths.delete(oldest);
    }
  }

  function noteReasoning(sid, text) {
    if (sid === void 0 || typeof text !== "string" || text.length === 0) return;
    const st = ensureStats(sid);
    st.chars += text.length;
    st.totalChars += text.length;
    const dn = countHits(DOUBT_RE, text);
    const cn = countHits(CONFLICT_RE, text);
    st.doubtHits += dn;
    st.conflictHits += cn;
    st.totalDoubt += dn;
    st.totalConflict += cn;
    // Short terse block that churns >=2 hedges with almost no verified progress:
    // this is the exact "抽风" shape measured in the real session.
    if (text.length <= COT_BURST_MAX_CHARS && (dn + cn) >= COT_BURST_MIN_HITS) {
      st.bursts += 1;
      st.totalBursts += 1;
    }
    // Privilege-wall hunting: wall + an elevation route in the same reasoning block.
    // Detect once, force the ask at the next assembly, then clear the flag.
    if (!st.privAskPending && PRIV_WALL_RE.test(text) && PRIV_BYPASS_RE.test(text)) {
      st.privAskPending = true;
      st.privAskCount += 1;
    }
    // bound the map (dropped sessions must not leak forever)
    if (runtime.cotStats.size > 200) {
      const oldest = runtime.cotStats.keys().next().value;
      if (oldest !== void 0 && oldest !== sid) runtime.cotStats.delete(oldest);
    }
  }
  /** Weighted litigation density per 1000 reasoning chars. */
  function cotDensity(st) {
    if (!st || st.chars <= 0) return 0;
    return (st.doubtHits + st.conflictHits * CONFLICT_WEIGHT) / st.chars * 1000;
  }

  if (ctx && typeof ctx.on === "function") {
    try {
      ctx.on("session/event", (session, event) => {
        try {
          if (!event) return;
          const sid = sessionIdOf(session);
          // 会话报废风险 signal: the runtime answered "unknown tool <name>".
          if (event.type === "tool/result") {
            const errCode = event.data && event.data.error && event.data.error.code;
            let isUnknown = errCode === "UNKNOWN_TOOL";
            if (!isUnknown) {
              const msg = event.data && event.data.message;
              const txt = (msg && Array.isArray(msg.content))
                ? msg.content.map((c) => (c && c.text) || "").join(" ") : "";
              if (/unknown tool\s+["'`]/i.test(txt)) isUnknown = true;
            }
            if (isUnknown && runtime.brakes.rotGuard) {
              const rr = rotState(sid);
              if (rr) { rr.unknownToolErrors += 1; rotAdd(sid, ROT_UNKNOWN_TOOL, "unknown tool result"); }
            }
            return;
          }
          if (event.type !== "assistant/message") return;
          const blocks = event.data && event.data.message && event.data.message.content;
          if (!Array.isArray(blocks)) return;
          for (const b of blocks) {
            if (!b || typeof b !== "object") continue;
            if (b.type === "reasoning" && typeof b.text === "string") noteReasoning(sid, b.text);
            else if (b.type === "tool-call") noteToolCall(sid, b.name, b.arguments);
          }
        } catch (e) { /* never break the event stream */ }
      });
    } catch (e) { /* non-fatal */ }
  }

  /** Decide whether this assembly should inject the one-shot re-anchor. */
  function shouldReanchor(sid) {
    if (sid === void 0) return false;
    const st = runtime.cotStats.get(sid);
    if (!st) return false;
    if (Date.now() - st.lastReanchor < COT_REANCHOR_COOLDOWN_MS) return false;
    // Path A: sustained weighted litigation density over a big reasoning window.
    const dense = st.chars >= COT_REANCHOR_MIN_CHARS && cotDensity(st) >= COT_REANCHOR_DENSITY;
    // Path B: repeated short "抽风" bursts — terse blocks churning options with no
    // verified progress. This is the shape measured in real long sessions and is
    // what doubt-word counting alone misses.
    const bursty = st.bursts >= COT_REANCHOR_BURSTS && st.chars >= COT_REANCHOR_BURST_MIN_CHARS;
    return dense || bursty;
  }

  /** Consume the re-anchor window: reset the counters so we do not spam. */
  function consumeReanchor(sid) {
    const st = runtime.cotStats.get(sid);
    if (!st) return;
    st.chars = 0;
    st.doubtHits = 0;
    st.conflictHits = 0;
    st.bursts = 0;
    st.lastReanchor = Date.now();
    runtime.reanchorInjected += 1;
    recordFishHit("reanchor");
  }

  // ─────────────────────────────────────────────────────────────────────────
  // Lightweight per-session metering ("先驱" estimation). DSH's own output-token
  // fields are unreliable after replay, and custom APIs don't report a uniform
  // token rate, so we self-accumulate the quantities we CAN observe at assembly
  // (injected prompt length, assembly rounds) and offer a char→token estimate,
  // clearly labelled as an estimate. Sessions are keyed by id.
  // ─────────────────────────────────────────────────────────────────────────
  const meter = new Map();   // sessionId -> { assemblies, injectedChars, estTokens, firstSeenAt, lastSeenAt, lastGear }
  const CHARS_PER_TOKEN_EST = 3.5; // rough CJK/ASCII mixed heuristic

  // 重载宿主入口: 启动时恢复上次保存的运行时状态(档位/授权/计量/prompt 覆盖)。
  // 这是在 DSH 固定-URL ESM 加载下(宿主代码热重载不可行)能做到的最接近热重载的体验:
  // 保存全部状态 → 重启 DSH → 自动恢复,状态不丢。
  try { if (restoreState()) auditPush({ at: Date.now(), session: null, event: "state-restored" }); } catch (e) { /* non-fatal */ }
  // Surface a bad profile config once, in the audit trail (not just in memory).
  if (cfgIssue) {
    try {
      auditPush({ at: cfgIssue.at, session: null, event: "config-invalid", field: cfgIssue.field, given: cfgIssue.given, used: cfgIssue.used });
      runtime.lastError = `config: invalid ${cfgIssue.field} "${cfgIssue.given}" -> fell back to "${cfgIssue.used}"`;
    } catch (e) { /* non-fatal */ }
  }

  function bumpMeter(sid, gear, injectedChars) {
    if (sid === void 0) return;
    const m = meter.get(sid) || { assemblies: 0, injectedChars: 0, estTokens: 0, firstSeenAt: Date.now(), lastSeenAt: Date.now(), lastGear: null };
    m.assemblies += 1;
    m.injectedChars += injectedChars;
    m.estTokens = Math.round(m.injectedChars / CHARS_PER_TOKEN_EST);
    m.lastSeenAt = Date.now();
    m.lastGear = gear;
    meter.set(sid, m);
  }

  /** Aggregate how many sessions currently sit on each gear (auto expanded to the
   *  gear the agent actually chose). Answers "what is the risk/usage spread now?". */
  function gearDistribution() {
    const dist = {};
    for (const g of GEARS) dist[g.id] = 0;
    const counted = new Set();
    for (const [sid] of meter) {
      const g = sessionGear.has(sid) ? sessionGear.get(sid) : currentGear(sid);
      const effective = g === AUTO_GEAR
        ? (runtime.autoChosen.get(sid) || (meter.get(sid) && meter.get(sid).lastGear) || AUTO_GEAR)
        : g;
      dist[effective] = (dist[effective] || 0) + 1;
      counted.add(sid);
    }
    // Sessions configured but not yet metered still count toward the picture.
    for (const [sid, g] of sessionGear) {
      if (counted.has(sid)) continue;
      const effective = g === AUTO_GEAR ? (runtime.autoChosen.get(sid) || AUTO_GEAR) : g;
      dist[effective] = (dist[effective] || 0) + 1;
    }
    return {
      byGear: dist,
      total: Object.values(dist).reduce((a, b) => a + b, 0),
      highRisk: [...HIGH_GEARS].reduce((a, g) => a + (dist[g] || 0), 0),
      auto: dist[AUTO_GEAR] || 0,
    };
  }

  function meterSummary() {    // Latest injection gear per session (authoritative), merged with meter counters
    // and (when the projection registry is available) the real provider token
    // record accumulated over the durable session log.
    const out = {};
    const seen = new Set();
    for (const snap of lastInjection.values()) { if (!seen.has(snap.gear) && snap.gear) { seen.add(snap.gear); } }
    for (const [sid, m] of meter) {
      const g = sessionGear.has(sid) ? sessionGear.get(sid) : currentGear(sid);
      const p = projStateOf(sid); // undefined when no projection for this session
      // Full-auto sessions: the configured gear is "auto", but the intensity that
      // actually ran is whatever the agent reported (or the last injection's gear).
      const autoPick = g === AUTO_GEAR ? (runtime.autoChosen.get(sid) || null) : null;
      out[sid] = {
        gear: g,
        // Effective intensity actually applied, so "auto" never hides the real gear.
        effectiveGear: autoPick || (m.lastGear && m.lastGear !== AUTO_GEAR ? m.lastGear : g),
        autoChosen: autoPick,
        unlimited: !!(consent.get(sid) && consent.get(sid).unlimited),
        consented: humanConsented(sid),
        assemblies: m.assemblies,
        injectedChars: m.injectedChars,
        estTokens: m.estTokens,
        firstSeenAt: m.firstSeenAt,
        lastSeenAt: m.lastSeenAt,
        // Real per-session token record from the durable-log projection (if any)
        proj: p || null,
      };
    }
    return out;
  }

  /** Read our `mbfgaTokens` projection state for a session (guarded). */
  function projStateOf(sid) {
    if (sid === void 0) return void 0;
    const _ps = probeOptional("sessionProjections");
    if (!_ps || typeof _ps.stateOf !== "function") return void 0;
    try { return _ps.stateOf(sid, "mbfgaTokens"); }
    catch (e) { return void 0; }
  }

  const sessionIdOfCtx = (anyCtx) => {
    try {
      return anyCtx && anyCtx.agent && anyCtx.agent.session && anyCtx.agent.session.header
        ? String(anyCtx.agent.session.header.id)
        : void 0;
    } catch (e) {
      return void 0;
    }
  };

  const sessionIdOfExec = (exec) => {
    try {
      return exec && exec.agent && exec.agent.session && exec.agent.session.header
        ? String(exec.agent.session.header.id)
        : void 0;
    } catch (e) {
      return void 0;
    }
  };

  function currentGear(sessionId) {
    return resolveGear(sessionGear, sessionId, cfg.defaultGear);
  }

  function displayLabel(sessionId) {
    const c = customLabels.get(sessionId);
    if (c && c.zh) return c.zh;
    return headingFor(currentGear(sessionId));
  }

  function setGear(sessionId, gear, label, opts) {
    if (!isValidGear(gear)) return { ok: false, error: `unknown gear "${gear}"` };
    const allowHigh = !!(opts && opts.allowHigh);
    const byHuman = !!(opts && opts.byHuman);
    const byAgent = !!(opts && opts.byAgent);
    // Full auto is a meta gear, not a high-risk one: setting it needs no consent.
    // But an agent may NOT self-select auto unless it is already in auto mode — that
    // would let it grant itself the high-risk bypass. Humans may always set it.
    if (gear === AUTO_GEAR && byAgent && !byHuman) {
      const cur = sessionId !== void 0 ? currentGear(sessionId) : void 0;
      if (cur !== AUTO_GEAR) {
        return { ok: false, error: "gear \"auto\" must be enabled by the human in the UI", needsHuman: true };
      }
    }
    if (gear !== AUTO_GEAR && HIGH_GEARS.has(gear) && !allowHigh && !humanConsented(sessionId)) {
      // Inside full auto the human already opted into agent-chosen intensity, so the
      // per-gear consent gate is satisfied by the auto opt-in itself.
      const cur = sessionId !== void 0 ? currentGear(sessionId) : void 0;
      if (!(cur === AUTO_GEAR && byAgent)) {
        return {
          ok: false,
          error: `gear "${gear}" requires explicit human consent in the UI (high-risk). `,
          needsConsent: true,
          noticeVersion: CONSENT_NOTICE_VERSION,
        };
      }
    }
    const prev = sessionId !== void 0 ? currentGear(sessionId) : void 0;
    if (sessionId !== void 0) {
      sessionGear.set(sessionId, gear);
      const lab = label && typeof label === "object" ? label : label != null ? { zh: String(label), en: String(label) } : null;
      if (lab && (lab.zh || lab.en)) customLabels.set(sessionId, { zh: lab.zh || "", en: lab.en || "" });
      else customLabels.delete(sessionId);
      // Leaving full-auto invalidates the previously reported auto pick, otherwise
      // the header keeps showing "auto -> <old gear>" for a pinned gear.
      if (gear !== AUTO_GEAR) {
        runtime.autoChosen.delete(sessionId);
        runtime.autoSessions.delete(sessionId);
      } else {
        runtime.autoSessions.add(sessionId);
      }
    }
    if (sessionId !== void 0 && HIGH_GEARS.has(gear)) {
      auditPush({ at: Date.now(), session: sessionId, event: "set-high", gear, byHuman: !!byHuman, allowHigh: !!allowHigh });
    }
    void prev;
    return { ok: true, gear };
  }

  function auditPush(entry) {
    audit.push(entry);
    if (audit.length > AUDIT_MAX) audit.splice(0, audit.length - AUDIT_MAX);
    persistAudit(entry);
  }

  /** A session has a live, matching-version human consent grant.
   *  `bounded` grants expire after CONSENT_TTL_MS; `unlimited` grants persist
   *  until revoked (revokeHighConsent / reset / emergency kill). */
  function humanConsented(sid) {
    if (sid === void 0) return false;
    const g = consent.get(sid);
    if (!g) return false;
    if (g.noticeVersion !== CONSENT_NOTICE_VERSION) return false;
    if (!g.confirmWordMatched) return false;
    if (!g.unlimited && Date.now() - g.grantedAt > CONSENT_TTL_MS) { consent.delete(sid); return false; }
    return true;
  }

  /** Server-side grant, only invoked by /activate-high after validating the
   *  notice version, the human-typed confirm word, and a host-issued challenge. */
  /** Servers a per-session, host-bound challenge string. A bare POST to
   *  /activate-high cannot fabricate this without having asked /high-gate for a
   *  fresh one, so the countdown flows through the host and self-authorization
   *  (e.g. by the agent or a script) is rejected. */
  function hostChallenge(sid) {
    return `${sid}:${CONSENT_CONFIRM_WORD}:mbfga:${selfCheck.startedAt}`;
  }

  function grantHighConsent(sid, opts) {
    if (sid === void 0) return false;
    const unlimited = !!(opts && opts.unlimited);
    consent.set(sid, { grantedAt: Date.now(), noticeVersion: CONSENT_NOTICE_VERSION, confirmWordMatched: true, unlimited });
    auditPush({ at: Date.now(), session: sid, event: unlimited ? "consent-unlimited-granted" : "consent-granted", noticeVersion: CONSENT_NOTICE_VERSION, unlimited });
    return true;
  }

  function revokeHighConsent(sid) {
    if (sid !== void 0) consent.delete(sid);
  }

  function resetSession(sessionId) {
    if (sessionId === void 0) {
      sessionGear.clear();
      customLabels.clear();
      runtime.autoChosen.clear();
      runtime.autoSessions.clear();
      return;
    }
    sessionGear.delete(sessionId);
    customLabels.delete(sessionId);
    // Drop the full-auto bookkeeping too, otherwise /current keeps reporting a
    // stale "auto -> <gear>" after the session was reset.
    runtime.autoChosen.delete(sessionId);
    runtime.autoSessions.delete(sessionId);
  }

  let patchedDev;
  /** 1) System-prompt section injection (the core mechanism).
   *
   *  Returning "" injects nothing: DSH filters empty sections out of the
   *  rendered prompt (`renderPrompt` -> `.filter((text) => text.length > 0)`),
   *  so the kill switch and every fail-safe path produce a prompt identical to
   *  having no MBFGA at all. This resolver must never throw — a throwing
   *  resolver aborts prompt assembly and breaks the session. */
  ctx.systemPrompt.section({
    name: "mbfga:gear",
    // 20050：排在 dsh-fuck(20100) 之前、no-shit-output(20000) 之后。
    // 为什么不是 10250：10250 在 dsh-fuck 旧位(5100)之后、NoShitOutPut(20000)之前，
    // 而 20000 那句「does not change mode, safety, permission, or approval rules」
    // 会压住它。挪到 20000 之后，齿轮指令才真正是尾部。
    order: 20050,
    text: (context) => {
      try {
        selfCheck.sectionRegistered = true;
        selfCheck.assemblyCount += 1;
        if (!runtime.injectionEnabled) {
          runtime.skips += 1;
          return "";
        }
        const sid = sessionIdOfCtx(context);
        const gear = currentGear(sid);
        // Full auto: the meta gear bypasses the human-only high-risk gate because the
        // user opted in by selecting 全自动. The agent then picks a concrete gear per
        // turn; we record that self-selected gear for display/telemetry only.
        const isAuto = gear === AUTO_GEAR;
        // High-risk gears stop injecting once the session's consent grant lapses.
        // This is stricter than "consent is just the entry gate": an expired
        // grant renders the session as if MBFGA were off for that gear, so the
        // model never keeps running on a stale high-risk directive.
        if (!isAuto && HIGH_GEARS.has(gear) && !humanConsented(sid)) {
          runtime.skips += 1;
          runtime.lastGearBlock = { gear, reason: sid === void 0 ? "no-session" : "consent-expired-or-absent", at: Date.now() };
          return "";
        }
        if (isAuto && sid !== void 0) {
          // Track that this session runs full-auto; the chosen gear is recorded by
          // the tool's report path and only read back for display.
          runtime.autoSessions.add(sid);
        }
        const lbl = customLabels.get(sid);
        const heading = lbl && lbl.zh ? `${lbl.zh} (${gear})` : headingFor(gear);
        let finalText = promptForGear(gear, heading, runtime.promptOverrides.get(gear));
        // Dynamic anti-litigation re-anchor: if this session's recent reasoning is
        // re-checking settled points above threshold, append a one-shot corrective
        // block for THIS assembly only (then reset the window + cooldown).
        if (runtime.brakes.reanchor && shouldReanchor(sid)) {
          finalText = finalText + "\n\n" + COT_REANCHOR_TEXT;
          consumeReanchor(sid);
        }
        // Privilege-wall brake: elevation-hunting detected -> force the ask once.
        if (sid !== void 0) {
          const ps = runtime.cotStats.get(sid);
          if (ps && ps.privAskPending && runtime.brakes.privilegeWall) {
            finalText = finalText + "\n\n" + PRIVILEGE_ASK_TEXT;
            ps.privAskPending = false;
            runtime.privAskInjected += 1;
            recordFishHit("privilegeWall");
          }
          // Read-loop brake: same file re-read past threshold -> READ-ONCE once.
          if (ps && ps.readLoopPending && runtime.brakes.readOnce) {
            finalText = finalText + "\n\n" + READ_ONCE_TEXT;
            ps.readLoopPending = false;
            ps.readOnceInjected = (ps.readOnceInjected || 0) + 1;
            runtime.readOnceInjected += 1;
            recordFishHit("readOnce");
          }
        }
        // Fake-invocation brake: the previous turn wrote a tool call as text.
        // This is the detect→correct link with the invocation protocol below.
        if (sid !== void 0 && runtime.brakes.noFakeCall && runtime.protocol.fakeCallPending.get(sid)) {
          finalText = finalText + "\n\n" + NO_FAKE_CALL_TEXT;
          runtime.protocol.fakeCallPending.delete(sid);
          runtime.protocol.fakeCallInjections += 1;
          recordFishHit("noFakeCall");
        }
        // Snapshot the exact section text this assembly injected into the prompt.
        patchedDev = finalText;
        const injLen = finalText ? finalText.length : 0;
        if (sid !== void 0) {
          const snap = { gear, label: (lbl && (lbl.zh || lbl.en)) || headingFor(gear), text: finalText, at: Date.now() };
          lastInjection.set(sid, snap);
          bumpMeter(sid, gear, injLen);
          latestInjection = snap;
        }
        return finalText;
      } catch (error) {
        // Fail-safe: never let MBFGA abort prompt assembly or break a session.
        runtime.lastError = `section: ${(error && error.message) || String(error)}`;
        runtime.skips += 1;
        return "";
      }
    },
  });

  /** 1b) System-level hard-rules section. Injected unconditionally (subject only to
   *  the master kill switch), ordered AFTER the gear section so the 11 hard
   *  constraints are always the last word — even when a gear body has been
   *  overridden with custom text, the hard rules still apply. */
  ctx.systemPrompt.section({
    name: "mbfga:hard-rules",
    order: 20060,
    text: (context) => {
      try {
        if (!runtime.injectionEnabled) return "";
        return HARD_RULES;
      } catch (e) { return ""; }
    },
  });

  /** 1c) Invocation-protocol section (merged in from NoShitOutPut).
   *  Governs CALL FORMAT only, not intensity — placed after the hard rules so the
   *  "native tool calls only" contract is the last invocation word the model reads. */
  ctx.systemPrompt.section({
    name: "mbfga:protocol",
    order: 20070,
    interpolate: false,
    text: () => {
      try {
        if (!runtime.injectionEnabled || !runtime.protocol.enabled) return "";
        return PROTOCOL_TEXT;
      } catch (e) { return ""; }
    },
  });

  /** 1d) Stream wrapper: detect fake invocations (a tool call written as text) and
   *  append a local diagnostic footer. This is the DETECT half; the gear section's
   *  NO-FAKE-CALL block is the CORRECT half.
   *
   *  Footer policy (load-bearing): never append when the step carries native tool
   *  calls. The footer is a text block; if it lands after a tool-call the adapter
   *  splits it into a separate message and tool_use/tool_result stop being adjacent,
   *  which the provider rejects with "messages.N.M tool_result missing". */
  if (ctx && typeof ctx.on === "function" && probeOptional("llm")) {
    try {
      ctx.on("llm/stream", (options, next) => {
        // Sub-purpose streams (summaries, subagents) are not user-facing turns.
        if (options && options.purpose !== void 0) return next();
        const sid = options && options.sessionId ? String(options.sessionId) : void 0;
        // 会话报废守卫：已判定报废的会话不再进模型 —— 直接返回终止说明流。
        if (sid !== void 0 && runtime.brakes.rotGuard) {
          const rs = runtime.rot.get(sid);
          if (rs && rs.condemnedAt && !rotExemptActive(rs)) {
            // 刚过豁免期时明确说「豁免已结束」，而不是重复第一次的话术。
            const ended = !!(rs.exemptUntil && rs.exemptUntil <= Date.now());
            return rotTerminalStream(sid, { exemptEnded: ended });
          }
        }
        const stream = next();
        return (async function* () {
          let text = "";
          let blockCalls = 0;
          const callIds = new Set();
          let maxIndex = -1;
          let footerAdded = false;
          for await (const chunk of stream) {
            if (chunk && typeof chunk === "object") {
              if (chunk.type === "text-delta" && typeof chunk.text === "string") text += chunk.text;
              else if (chunk.type === "tool-call-delta" && chunk.id) callIds.add(chunk.id);
              else if (chunk.type === "block-end" && chunk.block && chunk.block.type === "tool-call") blockCalls += 1;
              if (Number.isInteger(chunk.index)) maxIndex = Math.max(maxIndex, chunk.index);
            }
            if (chunk && chunk.type === "finish" && !footerAdded && text.indexOf(PROTOCOL_FOOTER_MARK) < 0) {
              const nativeCalls = Math.max(blockCalls, callIds.size);
              const toolNames = new Set(((options && options.tools) || [])
                .map((tool) => (tool && tool.function && tool.function.name) || (tool && tool.name))
                .filter(Boolean));
              const det = detectFakeCall(text, toolNames);
              const markers = det.markers;
              runtime.protocol.lastMarkers = markers;
              runtime.protocol.lastUnknownNames = det.unknown.slice(0, 8);
              if (markers > 0) {
                runtime.protocol.fakeCallCount += 1;
                if (sid !== void 0) runtime.protocol.fakeCallPending.set(sid, true);
                if (sid !== void 0 && runtime.brakes.rotGuard) {
                  const rr = rotState(sid);
                  rr.fakeTurns += 1;
                  rotAdd(sid, rr.fakeTurns === 1 ? ROT_FAKE_FIRST : ROT_FAKE_AGAIN,
                    "pseudo tool call in text" + (det.unknown.length ? " (" + det.unknown.slice(0, 3).join(",") + ")" : ""));
                }
              }
              // 豁免期提示：首次发完整说明，之后每轮发一行纯文本倒计时。
              // 只在无原生工具调用的终结步追加，避免插在 tool_use/tool_result
              // 之间破坏消息序列（provider 会报 tool_result missing）。
              // 纯文本，不依赖 KaTeX —— 2026-12-24 实测 ```math 在本机不渲染。
              if (sid !== void 0 && nativeCalls === 0) {
                const rx = runtime.rot.get(sid);
                if (rx && rotExemptActive(rx)) {
                  const block = rx.exemptNoticePending ? rotExemptNotice(rx) : rotExemptCountdown(rx);
                  rx.exemptNoticePending = false;
                  const noticeIdx = maxIndex + 1;
                  maxIndex = noticeIdx;
                  const noticeText = "\n\n" + block;
                  yield { type: "text-delta", index: noticeIdx, text: noticeText };
                  yield { type: "block-end", index: noticeIdx, block: { type: "text", text: noticeText } };
                }
              }
              // Only a terminal step (no native calls) may carry the footer.
              if (nativeCalls === 0 && runtime.protocol.footer) {
                footerAdded = true;
                const footer = buildProtocolFooter(markers, nativeCalls, options);
                const index = maxIndex + 1;
                yield { type: "text-delta", index, text: footer };
                yield { type: "block-end", index, block: { type: "text", text: footer } };
              }
            }
            yield chunk;
          }
        })();
      });
    } catch (e) { /* non-fatal */ }
  }

  /** Local diagnostic footer: reports fake-call markers + tool-schema presence. */
  /** 本地自检页脚（面向用户的中文输出；不进 prompt，因此不消耗 token）。
   *  只报告诊断信息：是否出现伪调用标记、原生工具调用数、工具 schema 是否注入。 */
  function buildProtocolFooter(markers, nativeCalls, options) {
    const names = ((options && options.tools) || [])
      .map((tool) => (tool && tool.function && tool.function.name) || (tool && tool.name))
      .filter(Boolean);
    const hasAsk = names.indexOf("ask_user_question") >= 0;
    const hasGoal = names.indexOf("update_goal") >= 0;
    const shit = markers > 0;
    const toolsLabel = names.length === 0 ? "0（未注入）" : String(names.length);
    // 战绩彩蛋：有真实命中时附一句烂梗（不影响任何行为）
    const fr = (typeof rankFor === "function") ? rankFor(0) : null;
    const fishTail = (runtime.fish.total > 0 && runtime.fish.lastLine)
      ? " | 战绩：" + rankFor(runtime.fish.total).zh + "（累计中奖 " + runtime.fish.total + " 次）· " + runtime.fish.lastLine
      : " | 战绩：滚木（空气）";
    return `\n\n${PROTOCOL_FOOTER_MARK} 本地自检：` +
      `伪调用=${shit ? "有" : "无"} 标记数=${markers} 原生工具调用=${nativeCalls} ` +
      `工具数=${toolsLabel} 提问工具=${hasAsk ? "有" : "无"} goal工具=${hasGoal ? "有" : "无"}${fishTail}`;
  }

  /** 2) Agent tool (model may switch the gear).
   *
   *  Registered as a plain definition whose `parameters` is an already-normalized
   *  object-rooted JSON Schema — exactly the shape `defineTool` would have
   *  produced, but without importing the package. `ctx.tools.register` validates
   *  only `output.schema`, and the model-facing projection passes `parameters`
   *  through untouched, so this is the authoritative wire schema.
   */
  const toolParameters = {
    type: "object",
    properties: {
      gear: {
        type: "string",
        enum: GEARS.map((g) => g.id),
        description: "The gear to set for this session, or 'auto' for FULL AUTO (you then pick the intensity per turn and report it here). High-risk gears (insane, heavy-engineering) still need human consent UNLESS the session is already in full-auto.",
      },
      report: {
        type: "boolean",
        description: "Full-auto only: set true to just REPORT the gear you chose for this turn without pinning it (the session stays in auto).",
      },
      label: {
        type: "string",
        description: "Optional short display label shown in the header control (e.g. your chosen mode).",
      },
    },
    required: ["gear"],
  };
  // Fail-safe guard. The model API rejects a tool whose `parameters` is not an
  // object-rooted JSON Schema (`type: null`), and that single rejection fails
  // EVERY request of EVERY conversation. Such a schema must therefore never
  // reach the registry: skip the tool, keep the section and the UI alive, and
  // surface the reason in the self-check panel.
  const toolSchemaOk = toolParameters.type === "object" && typeof toolParameters.properties === "object";
  if (!toolSchemaOk) {
    selfCheck.toolSkipped = true;
    runtime.lastError = "tool: parameters are not an object-rooted JSON Schema; tool skipped";
    console.error("[mbfga] " + runtime.lastError);
  } else {
    try {
      ctx.tools.register({
        name: "mbfga_set_gear",
        description:
          "Change the token-consumption gear for the current session (Make Big Fish Great Again plugin). "
          + "Gears from most economical to most thorough: conservative, moderate, slightly-aggressive, "
          + "quite-aggressive, insane, heavy-engineering. Lower gears spend fewer tokens (terser outputs, fewer "
          + "tool calls); higher gears spend more (deeper reasoning, exhaustive enumeration, more verification). "
          + "Use it when the user asks you to be more or less thorough, or to adapt your output length.",
        parameters: toolParameters,
        output: {
          schema: { type: "object", additionalProperties: true },
          render: (args, value) => [
            { type: "text", text: value && value.gear ? `MBFGA gear -> ${value.gear}` : String((value && value.error) || "unchanged") },
          ],
        },
        execute: async (args, exec) => {
          const sid = sessionIdOfExec(exec);
          const gear = args && typeof args.gear === "string" ? args.gear : "";
          const cur = sid !== void 0 ? currentGear(sid) : void 0;
          // Full-auto REPORT mode: record what the agent chose for this turn without
          // pinning it, so the UI can show "全自动 → 实际档位" and the next turn re-decides.
          if (args && args.report === true && cur === AUTO_GEAR && isConcreteGear(gear)) {
            if (sid !== void 0) {
              runtime.autoChosen.set(sid, gear);
              const snap = { gear: AUTO_GEAR, chosen: gear, label: headingFor(AUTO_GEAR), text: null, at: Date.now() };
              lastInjection.set(sid, snap);
              latestInjection = snap;
            }
            return { ok: true, gear, mode: "auto", reported: true, session: sid };
          }
          // Outside full-auto the agent path still has no human-consent proof, so the
          // gate rejects high gears. Inside full-auto setGear allows them by design.
          if (HIGH_GEARS.has(gear) && cur !== AUTO_GEAR) {
            return { ok: false, gear, session: sid, error: `gear "${gear}" is human-only; activate it from the MBFGA UI` };
          }
          const res = setGear(sid, gear, args && args.label, { byAgent: true });
          auditPush({ at: Date.now(), session: sid || null, event: "tool-set", gear, ok: res.ok });
          return { ok: res.ok, gear: res.gear, session: sid, error: res.error, needsHuman: res.needsHuman, needsConsent: res.needsConsent };
        },
      });
      selfCheck.toolRegistered = true;
    } catch (error) {
      selfCheck.toolSkipped = true;
      runtime.lastError = `tool: ${(error && error.message) || String(error)}`;
      console.error("[mbfga] " + runtime.lastError);
    }
  }

  /** 3) Web UI API (mirrors the proven save-token webServer pattern). */
  ctx.effect(() => {
    const handler = async (req, res) => {
      try {
        const url = new URL(String(req.url || "/"), "http://localhost");
        const path = url.pathname.replace(/\/+$/, "");
        const action = path.split("/").pop() || "";
        const q = url.searchParams;

        if (req.method === "GET" && action === "health") {
          selfCheck.serverRegistered = true;
          sendJson(res, 200, {
            ok: true,
            service: "mbfga",
            startedAt: selfCheck.startedAt,
            uptimeMs: Date.now() - selfCheck.startedAt,
            assemblyCount: selfCheck.assemblyCount,
            sectionRegistered: selfCheck.sectionRegistered,
            toolRegistered: selfCheck.toolRegistered,
            toolSkipped: selfCheck.toolSkipped,
            serverRegistered: selfCheck.serverRegistered,
            injectionEnabled: runtime.injectionEnabled,
            skips: runtime.skips,
            lastError: runtime.lastError,
            overrideCount: runtime.promptOverrides.size,
            defaultGear: cfg.defaultGear,
            sessionGearCount: sessionGear.size,
            lastInjectionCount: lastInjection.size,
            consentedSessions: [...consent.keys()].filter((s) => humanConsented(s)).length,
            highGears: [...HIGH_GEARS],
            noticeVersion: CONSENT_NOTICE_VERSION,
            auditFile: AUDIT_FILE || null,
            // Cross-version transparency: which optional capabilities this DSH
            // build provides. Missing ones degrade gracefully, never fatally.
            optionalServices: {
              sessionProjections: !!probeOptional("sessionProjections"),
              llm: !!probeOptional("llm"),
            },
            meteredSessions: meter.size,
            // Gear distribution: one-glance risk/usage picture across all sessions.
            brakes: { ...runtime.brakes },
            autoSessions: runtime.autoSessions.size,
            gearDistribution: gearDistribution(),
            // Non-null when the profile config asked for an invalid gear.
            configIssue: cfgIssue,
            // Invocation-protocol governance (merged NoShitOutPut duties).
            protocol: {
              enabled: runtime.protocol.enabled,
              footer: runtime.protocol.footer,
              fakeCallCount: runtime.protocol.fakeCallCount,
              fakeCallInjections: runtime.protocol.fakeCallInjections,
            },
            rot: {
              condemned: runtime.rotCondemned,
              tracked: runtime.rot.size,
              exempt: [...runtime.rot.values()].filter((r) => rotExemptActive(r)).length,
              revived: runtime.rotRevived,
              exemptPeriodMs: ROT_EXEMPT_MS,
            },
          });
          return;
        }
        if (req.method === "GET" && action === "state") {
          const sid = q.get("session") || void 0;
          sendJson(res, 200, {
            ok: true,
            injectionEnabled: runtime.injectionEnabled,
            gear: currentGear(sid),
            label: displayLabel(sid),
            defaultGear: cfg.defaultGear,
            gears: GEARS,
            highGears: [...HIGH_GEARS],
            humanConsented: sid !== void 0 ? humanConsented(sid) : false,
            unlimitedConsent: sid !== void 0 ? !!(consent.get(sid) && consent.get(sid).unlimited) : false,
            noticeVersion: CONSENT_NOTICE_VERSION,
            overrides: [...runtime.promptOverrides.keys()],
            lastError: runtime.lastError,
            skips: runtime.skips,
            lastGearBlock: runtime.lastGearBlock,
            assemblyCount: selfCheck.assemblyCount,
            toolRegistered: selfCheck.toolRegistered,
            toolSkipped: selfCheck.toolSkipped,
          });
          return;
        }
        // Locale payload for the client (single source of UI strings).
        if (req.method === "GET" && action === "locale") {
          const want = (q.get("lang") || "zh").toLowerCase();
          const lang = want.startsWith("en") ? "en" : "zh";
          let data = null;
          try {
            const file = join(dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..", "locale", lang + ".json");
            data = JSON.parse(readFileSync(file, "utf8"));
          } catch (e) {
            try { data = JSON.parse(readFileSync(join(process.cwd(), "locale", lang + ".json"), "utf8")); } catch (e2) { data = null; }
          }
          sendJson(res, 200, { ok: true, lang, strings: (data && data.ui) || {}, meta: (data && data.meta) || {} });
          return;
        }
        if (req.method === "GET" && action === "gears") {          sendJson(res, 200, {
            ok: true, defaultGear: cfg.defaultGear, gears: GEARS,
            // Single source of truth for the client: never hardcode gear risk there.
            highGears: [...HIGH_GEARS],
            autoGear: AUTO_GEAR,
          });
          return;
        }
        if (req.method === "GET" && action === "current") {
          const sid = q.get("session") || void 0;
          sendJson(res, 200, {
            ok: true, session: sid || null, gear: currentGear(sid), label: displayLabel(sid),
            // Full-auto: the gear the agent reported choosing this turn (display only).
            autoChosen: (sid !== void 0 && currentGear(sid) === AUTO_GEAR) ? (runtime.autoChosen.get(sid) || null) : null,
          });
          return;
        }
        if (req.method === "GET" && action === "prompt") {
          const sid = q.get("session") || void 0;
          const inj = (sid !== void 0 && lastInjection.has(sid))
            ? lastInjection.get(sid)
            : (sid === void 0 ? latestInjection : null);
          sendJson(res, 200, {
            ok: true, session: sid || null, gear: currentGear(sid), label: displayLabel(sid),
            injected: inj ? { gear: inj.gear, label: inj.label, text: inj.text, at: inj.at } : null,
            source: inj ? "assembly-snapshot" : "none-yet",
            _sessionOfSnapshot: inj && sid === void 0 ? "(latest assembly)" : void 0,
          });
          return;
        }
        if (req.method === "POST" && (action === "set" || action === "reset")) {
          const body = await readBody(req);
          if (action === "reset") {
            resetSession(body && (typeof body.session === "string" ? body.session : void 0));
            const sid2 = body && (typeof body.session === "string" ? body.session : void 0);
            sendJson(res, 200, { ok: true, gear: currentGear(sid2), session: sid2 || null });
            return;
          }
          const sid = body && typeof body.session === "string" ? body.session : void 0;
          // /set cannot enter a high gear unless a valid human consent grant exists.
          const out = setGear(sid, body && body.gear, body && body.label, {});
          if (!out.ok) { sendJson(res, out.needsConsent ? 403 : 400, out); return; }
          sendJson(res, 200, { ok: true, gear: out.gear, session: sid || null });
          return;
        }
        // High-risk human activation. The client must present the current notice
        // version, the exact confirm word, and a host-issued challenge that it
        // obtained from a prior /high-gate call (after the UI countdown elapsed).
        // Without these the host refuses — direct /activate-high with a bare POST
        // cannot self-authorize because the challenge is issued by the host.
        if (req.method === "POST" && action === "activate-high") {
          const body = await readBody(req);
          const sid = body && typeof body.session === "string" ? body.session : void 0;
          auditPush({ at: Date.now(), session: sid || null, event: "activate-high-attempt", gear: body && body.gear, noticeVersion: body && body.noticeVersion });
          if (sid === void 0) { sendJson(res, 400, { ok: false, error: "session required" }); return; }
          const targetGear = body && typeof body.gear === "string" ? body.gear : void 0;
          if (targetGear !== void 0 && !HIGH_GEARS.has(targetGear)) { sendJson(res, 400, { ok: false, error: `not a high-risk gear: ${targetGear}` }); return; }
          // client must supply a fresh challenge it obtained from /high-gate
          if (String(body && body.challenge || "") !== hostChallenge(sid)) { sendJson(res, 403, { ok: false, error: "missing/stale challenge — obtain one from GET /high-gate (after the countdown)" }); return; }
          if (Number(body && body.noticeVersion) !== CONSENT_NOTICE_VERSION) { sendJson(res, 403, { ok: false, error: `notice version mismatch (server is v${CONSENT_NOTICE_VERSION})` }); return; }
          if (String(body && body.confirmWord || "").trim().toUpperCase() !== CONSENT_CONFIRM_WORD) { sendJson(res, 403, { ok: false, error: "confirmation word did not match" }); return; }
          // Unlimited grants remove the 10-minute TTL. Because that raises the
          // risk profile, the human must ALSO accept a second disclaimer before
          // the host will grant it — the UI alone cannot satisfy this requirement;
          // a bare POST without disclaimerAccepted=true is refused.
          const unlimited = !!(body && body.unlimited);
          if (unlimited) {
            if (!(body && body.disclaimerAccepted === true)) {
              auditPush({ at: Date.now(), session: sid, event: "consent-unlimited-rejected", gear: targetGear, noticeVersion: CONSENT_NOTICE_VERSION, reason: "disclaimer-not-accepted" });
              sendJson(res, 403, { ok: false, error: "unlimited grant requires disclaimerAccepted=true (second-level disclaimer)" }); return;
            }
          }
          const granted = grantHighConsent(sid, { unlimited });
          if (!granted) { sendJson(res, 500, { ok: false, error: "failed to grant" }); return; }
          let gearOut = null;
          if (targetGear !== void 0) {
            const r = setGear(sid, targetGear, body && body.label, { allowHigh: true, byHuman: true });
            gearOut = r.ok ? r.gear : null;
          }
          sendJson(res, 200, { ok: true, granted: true, gear: gearOut, session: sid, unlimited, expiresInMs: unlimited ? null : CONSENT_TTL_MS });
          return;
        }
        if (req.method === "GET" && action === "high-gate") {
          const sid = q.get("session") || void 0;
          const g = sid !== void 0 ? consent.get(sid) : void 0;
          sendJson(res, 200, {
            ok: true,
            noticeVersion: CONSENT_NOTICE_VERSION,
            confirmWord: CONSENT_CONFIRM_WORD,
            confirmWordLen: CONSENT_CONFIRM_WORD.length,
            ttlMs: CONSENT_TTL_MS,
            highGears: [...HIGH_GEARS],
            consented: sid !== void 0 ? humanConsented(sid) : false,
            unlimited: !!(g && g.unlimited),
            challenge: sid !== void 0 ? hostChallenge(sid) : null,
          });
          return;
        }
        // Hot master switch. Applies to the NEXT prompt assembly.
        if (req.method === "POST" && action === "injection") {
          const body = await readBody(req);
          const want = body && typeof body.enabled === "boolean" ? body.enabled : true;
          runtime.injectionEnabled = want;
          if (want) runtime.lastError = null;
          sendJson(res, 200, { ok: true, injectionEnabled: runtime.injectionEnabled });
          return;
        }
        // 会话报废风险 (session write-off risk) — live per-session score + revive.
        if (action === "rot") {
          if (req.method === "POST") {
            const body = await readBody(req);
            // clear：彻底删除该会话的 rot 记录（分数/伪调用次数/exempt 全部归零）。
            // 与 revive 的区别：revive 保留分数只给 20 分钟豁免窗口；clear 是真正归零，
            // 等于这个会话从未被判过报废。不传 sessionId 则清空全部会话。
            if (body && body.action === "clear") {
              const target = body.sessionId ? String(body.sessionId) : null;
              if (target) {
                const had = runtime.rot.get(target);
                runtime.rot.delete(target);
                auditPush({ at: Date.now(), session: target, event: "rot-cleared",
                  score: had ? had.score : 0, revives: had ? (had.revives || 0) : 0 });
              } else {
                const count = runtime.rot.size;
                runtime.rot.clear();
                auditPush({ at: Date.now(), session: null, event: "rot-cleared-all", count });
              }
            }
            if (body && body.action === "revive" && body.sessionId) {
              const rr = runtime.rot.get(String(body.sessionId));
              if (rr) {
                // 紧急启用 = 授予 20 分钟抢救窗口，而不是清零重来：
                // 分数保留，豁免到期后若仍超阈值会立刻重新终止。
                rr.exemptUntil = Date.now() + ROT_EXEMPT_MS;
                rr.exemptNoticePending = true;
                rr.revives = (rr.revives || 0) + 1;
                rr.level = rotLevel(rr);
                rr.lastAt = Date.now();
                runtime.rotRevived += 1;
                auditPush({ at: Date.now(), session: String(body.sessionId), event: "rot-revived",
                  score: rr.score, exemptMs: ROT_EXEMPT_MS, revives: rr.revives });
              }
            }
          }
          const qsid = q.get("sessionId") || q.get("session") || undefined;
          sendJson(res, 200, rotReport(qsid));
          return;
        }
        // Toggle each dynamic brake independently. GET reports, POST updates.
        if (action === "brakes") {
          if (req.method === "POST") {
            const body = await readBody(req);
            for (const k of ["reanchor", "privilegeWall", "readOnce", "noFakeCall", "rotGuard"]) {
              if (body && typeof body[k] === "boolean") runtime.brakes[k] = body[k];
            }
            auditPush({ at: Date.now(), session: null, event: "brakes-updated", brakes: { ...runtime.brakes } });
          }
          sendJson(res, 200, { ok: true, brakes: { ...runtime.brakes } });
          return;
        }
        // Invocation-protocol governance: report, or toggle section/footer.
        if (action === "protocol") {
          if (req.method === "POST") {
            const body = await readBody(req);
            if (body && typeof body.enabled === "boolean") runtime.protocol.enabled = body.enabled;
            if (body && typeof body.footer === "boolean") runtime.protocol.footer = body.footer;
            auditPush({ at: Date.now(), session: null, event: "protocol-updated", enabled: runtime.protocol.enabled, footer: runtime.protocol.footer });
          }
          sendJson(res, 200, {
            ok: true,
            enabled: runtime.protocol.enabled,
            footer: runtime.protocol.footer,
            fakeCallCount: runtime.protocol.fakeCallCount,
            fakeCallInjections: runtime.protocol.fakeCallInjections,
            lastMarkers: runtime.protocol.lastMarkers,
            lastUnknownNames: runtime.protocol.lastUnknownNames || [],
            pendingSessions: [...runtime.protocol.fakeCallPending.keys()],
            // The precise definition of "shit" this plugin acts on.
            shitDefinition: {
              meaning: "a tool call written as TEXT instead of the native tool_calls channel",
              xmlMarkers: ["<invoke", "</invoke", "<parameter", "</parameter", "<toolresult", "<function_results", "<function_calls", "<function_call", "<tool_call"],
              unregisteredNameRule: "any <name>/<tool_name> or name= in pseudo-call markup that is NOT in the registered DSH tool list counts as a marker",
              lineMarker: "a line whose first token is the word call",
              verdict: "shit = markers > 0",
            },
          });
          return;
        }
        // Emergency stop: disable injection immediately. GET is accepted too so a
        // plain URL works when the UI is unusable.
        if ((req.method === "POST" || req.method === "GET") && action === "panic") {
          runtime.injectionEnabled = false;
          sendJson(res, 200, {
            ok: true, injectionEnabled: false,
            note: "MBFGA injection disabled (hot, effective next assembly). Re-enable with POST /mbfga/api/injection {enabled:true}.",
          });
          return;
        }
        // Hot prompt edit: override one gear's body text without a restart.
        if (req.method === "POST" && action === "override") {
          const body = await readBody(req);
          const gear = body && typeof body.gear === "string" ? body.gear : "";
          if (!isValidGear(gear)) { sendJson(res, 400, { ok: false, error: `unknown gear "${gear}"` }); return; }
          const text = body && typeof body.text === "string" ? body.text : "";
          if (text.length > 0) runtime.promptOverrides.set(gear, text);
          else runtime.promptOverrides.delete(gear);
          auditPush({ at: Date.now(), session: null, event: text.length > 0 ? "override-set" : "override-clear", gear, length: text.length });
          sendJson(res, 200, { ok: true, gear, overridden: text.length > 0, length: text.length });
          return;
        }
        // Revert one (or every) prompt override back to the built-in body.
        if (req.method === "POST" && action === "override-revert") {
          const body = await readBody(req);
          const gear = body && typeof body.gear === "string" ? body.gear : "";
          if (gear && !isValidGear(gear)) { sendJson(res, 400, { ok: false, error: `unknown gear "${gear}"` }); return; }
          const reverted = gear ? (runtime.promptOverrides.delete(gear) ? 1 : 0) : runtime.promptOverrides.size;
          if (!gear) runtime.promptOverrides.clear();
          auditPush({ at: Date.now(), session: null, event: "override-revert", gear: gear || "(all)", count: reverted });
          sendJson(res, 200, { ok: true, reverted, remaining: runtime.promptOverrides.size });
          return;
        }
        // Inspect overrides: current text vs built-in text, so a bad edit is visible.
        if (req.method === "GET" && action === "override") {
          const gear = q.get("gear") || void 0;
          const dump = (id) => ({
            gear: id,
            overridden: runtime.promptOverrides.has(id),
            current: runtime.promptOverrides.get(id) || null,
            builtin: builtinBodyOf(id),
            chars: (runtime.promptOverrides.get(id) || builtinBodyOf(id) || "").length,
          });
          if (gear !== void 0) {
            if (!isValidGear(gear)) { sendJson(res, 400, { ok: false, error: `unknown gear "${gear}"` }); return; }
            sendJson(res, 200, { ok: true, item: dump(gear) });
            return;
          }
          sendJson(res, 200, { ok: true, items: GEARS.map((g) => dump(g.id)) });
          return;
        }
        // Dry-run: render the exact prompt text a gear WOULD inject right now,
        // including every dynamic brake, without touching any session state.
        if (req.method === "GET" && action === "preview") {
          const gear = q.get("gear") || cfg.defaultGear;
          if (!isValidGear(gear)) { sendJson(res, 400, { ok: false, error: `unknown gear "${gear}"` }); return; }
          const sid = q.get("session") || void 0;
          const text = promptForGear(gear, headingFor(gear), runtime.promptOverrides.get(gear));
          sendJson(res, 200, {
            ok: true, gear, session: sid || null, chars: text.length, text,
            brakes: { ...runtime.brakes },
            note: "dry-run: rendered from current config; no session state was read or changed",
          });
          return;
        }
        // 战绩系统：真实命中数 + 烂梗等级（滚木/中奖/摸鱼）。
        if (req.method === "GET" && action === "fish") {
          sendJson(res, 200, { ok: true, ...fishReport() });
          return;
        }
        if (req.method === "GET" && action === "meter") {
          sendJson(res, 200, {
            ok: true, summary: meterSummary(), heuristicCharsPerToken: CHARS_PER_TOKEN_EST, projRegistered: selfCheck.projRegistered,
            // Cross-version transparency: which optional capabilities this DSH
            // build provides. Missing ones degrade gracefully, never fatally.
            optionalServices: {
              sessionProjections: !!probeOptional("sessionProjections"),
              llm: !!probeOptional("llm"),
            },
            realtime: {
              enabled: !!runtime.realtime.lastChangeAt || runtime.realtime.changeCount > 0,
              lastChangeAt: runtime.realtime.lastChangeAt || 0,
              changeCount: runtime.realtime.changeCount,
              touched: [...runtime.realtime.touched],
            },
            // Dynamic anti-litigation telemetry: per-session doubt density + injections
            cot: {
              reanchorInjected: runtime.reanchorInjected,
              privAskInjected: runtime.privAskInjected,
              readOnceInjected: runtime.readOnceInjected,
              readLoopThreshold: READ_LOOP_THRESHOLD,
              thresholdPer1k: COT_REANCHOR_DENSITY,
              conflictWeight: CONFLICT_WEIGHT,
              minChars: COT_REANCHOR_MIN_CHARS,
              burstRule: { maxChars: COT_BURST_MAX_CHARS, minHits: COT_BURST_MIN_HITS, triggerBursts: COT_REANCHOR_BURSTS },
              sessions: [...runtime.cotStats.entries()].map(([sid, st]) => ({
                session: sid,
                // window (what the trigger currently sees)
                windowChars: Math.round(st.chars),
                windowDensityPer1k: Number(cotDensity(st).toFixed(2)),
                // lifetime totals (true litigation level; never reset on inject)
                reasoningChars: Math.round(st.totalChars),
                doubtHits: st.totalDoubt,
                conflictHits: st.totalConflict,
                bursts: st.totalBursts,
                privAskCount: st.privAskCount,
                readOnceInjected: st.readOnceInjected || 0,
                // top repeated-read paths (the measured 194x pathology)
                topRereads: [...(st.readPaths || new Map()).entries()]
                  .filter(([, n]) => n > 1)
                  .sort((a, b) => b[1] - a[1])
                  .slice(0, 5)
                  .map(([p, n]) => ({ path: p.length > 100 ? p.slice(0, 100) + '…' : p, reads: n })),
                densityPer1k: st.totalChars > 0
                  ? Number((((st.totalDoubt + st.totalConflict * CONFLICT_WEIGHT) / st.totalChars) * 1000).toFixed(2))
                  : 0,
                lastReanchorAt: st.lastReanchor || 0,
              })),
            },
          });
          return;
        }
        // 重载宿主入口: DSH 固定-URL ESM 加载下宿主代码不可热重载,但状态可持久化。
        // 本端点保存全部运行时状态(档位/授权/prompt 覆盖/计量)到磁盘,并提示用户
        // 重启 DSH;重启后 apply() 自动 restore 恢复,实现"接近热重载"、状态不丢。
        if (req.method === "POST" && action === "reload") {
          const saved = saveState();
          auditPush({ at: Date.now(), session: null, event: "reload-requested", saved });
          sendJson(res, 200, {
            ok: true, saved,
            state: STATE_FILE,
            message: "运行时状态已保存" + (saved ? "" : "(保存失败)") + "。DSH 固定-URL ESM 加载下宿主代码无法热重载,请重启 DSH 使宿主代码改动生效;重启后 MBFGA 会自动恢复档位/授权/计量等状态。",
          });
          return;
        }
        // Batch utility: reset every per-session gear override to the default.
        if (req.method === "POST" && action === "reset-all") {
          const cleared = sessionGear.size;
          sessionGear.clear();
          customLabels.clear();
          runtime.autoChosen.clear();
          runtime.autoSessions.clear();
          sendJson(res, 200, { ok: true, cleared, defaultGear: cfg.defaultGear });
          return;
        }
        // Revoke every high-risk / unlimited consent grant.
        if (req.method === "POST" && action === "revoke-all") {
          const n = consent.size;
          consent.clear();
          auditPush({ at: Date.now(), session: null, event: "consent-revoke-all", count: n });
          sendJson(res, 200, { ok: true, revoked: n });
          return;
        }
        // Export the persisted audit as JSONL (a raw download, not the JSON ring).
        if (req.method === "GET" && action === "audit-export") {
          let body = "";
          if (AUDIT_FILE && existsSync(AUDIT_FILE)) {
            try {
              body = readFileSync(AUDIT_FILE, "utf8");
            } catch (e) { body = ""; }
          }
          res.writeHead(200, {
            "content-type": "text/plain; charset=utf-8",
            "content-disposition": 'attachment; filename="mbfga-audit.jsonl"',
            "cache-control": "no-store",
          });
          res.end(body || (AUDIT_FILE ? "" : "# audit file not available (no writable profile dir)"));
          return;
        }
        if (req.method === "GET" && action === "audit") {
          sendJson(res, 200, { ok: true, limit: AUDIT_MAX, file: AUDIT_FILE || null, events: audit.slice(-200) });
          return;
        }
        sendJson(res, 404, { ok: false, error: "unknown MBFGA endpoint" });
      } catch (error) {
        sendJson(res, 500, { ok: false, error: String((error && error.message) || error) });
      }
    };
    return ctx.webServer.register({ kind: "prefix", path: "/mbfga", handler });
  }, "mbfga: ui api routes");
}

function sendJson(res, status, payload) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(payload));
}

async function readBody(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks).toString("utf8");
  if (!raw) return {};
  try { return JSON.parse(raw); } catch (e) { return {}; }
}