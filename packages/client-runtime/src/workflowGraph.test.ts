import type { WorkflowStep } from "@t3tools/contracts/workflow";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { describe, expect, it } from "@effect/vitest";

import {
  type FlowGraph,
  flowCorrectionTargets,
  flowProblems,
  sameFlow,
  withFlowAgent,
  withFlowLink,
  withoutFlowAgent,
} from "./workflowGraph.ts";
import { readFlowFile, writeFlowFile } from "./workflowGraphFile.ts";
import { flowAgentRuns, flowGraphOfRun } from "./workflowGraphRun.ts";

const agent = (id: string, name: string) => ({
  id,
  name,
  model: { instanceId: ProviderInstanceId.make("claudeAgent"), model: "claude-haiku-5-5" },
  prompt: `Do ${name}.`,
  x: 0,
  y: 0,
});
const graph: FlowGraph = {
  workflow: "ship",
  title: "Ship",
  agents: [agent("a", "Plan"), agent("b", "Build"), agent("c", "Review")],
  links: [
    { from: "a", to: "b" },
    { from: "b", to: "c" },
  ],
  corrections: [{ from: "c", to: "b", max: 2 }],
};
/** Plan, then two branches with a reviewer each, joined by one last agent. */
const branched: FlowGraph = {
  ...graph,
  agents: [
    agent("a", "Plan"),
    agent("b", "Back"),
    agent("br", "Back review"),
    agent("f", "Front"),
    agent("fr", "Front review"),
    agent("j", "Join"),
  ],
  links: [
    { from: "a", to: "b" },
    { from: "a", to: "f" },
    { from: "b", to: "br" },
    { from: "f", to: "fr" },
    { from: "br", to: "j" },
    { from: "fr", to: "j" },
  ],
  corrections: [
    { from: "br", to: "b", max: 1 },
    { from: "fr", to: "f", max: 2 },
  ],
};
const fresh = (drawn: FlowGraph) => writeFlowFile(null, drawn, { keepOlder: false }).source;

/** Runs a file's code against a stand-in for `T3`, with the reviewer's verdicts with the reviewer's verdicts in order. */
function run(source: string, reviews: Array<boolean> | ((name: string) => boolean)) {
  const calls: Array<{ readonly name: string; readonly options: any }> = [];
  const defined: Array<any> = [];
  const T3 = {
    workflow: (name: string, options: any, body: any) => defined.push({ name, options, body }),
    title: () => Effect.void,
    within: (_pool: string, _options: unknown, body: unknown) => body,
    stop: (reason: string) => Effect.fail(reason),
    agent: (name: string, options: any) =>
      Effect.sync(() => {
        calls.push({ name, options });
        return {
          value: options.returns
            ? {
                approved: typeof reviews === "function" ? reviews(name) : reviews.shift(),
                summary: "the summary",
                corrections: ["fix X"],
              }
            : `said by ${name}`,
          thread: options.thread ?? { threadId: `t-${name}` },
        };
      }),
  };
  new Function("T3", "Effect", "Schema", source)(T3, Effect, Schema);
  const body = defined.at(-1).body({ task: "the task", project: "p1" });
  return Effect.map(Effect.result(body as Effect.Effect<unknown, string>), (result: any) => ({
    calls,
    defined,
    result,
  }));
}

describe("generated flow", () => {
  it.effect("hands every earlier result on, and loops corrections in the same threads", () =>
    Effect.gen(function* () {
      const { calls, result } = yield* run(fresh(graph), [false, true]);
      expect(calls.map((call) => call.name)).toEqual([
        "plan",
        "build",
        "review",
        "build/fix-1",
        "review/fix-1",
      ]);
      expect(calls[2]!.options.brief).toContain("said by plan");
      expect(calls[2]!.options.brief).toContain("said by build");
      expect(calls[2]!.options.project).toBe("p1");
      expect(calls[3]!.options.thread).toEqual({ threadId: "t-build" });
      expect(calls[3]!.options.brief).toContain("- fix X");
      expect(calls[4]!.options.brief).toContain("said by build/fix-1");
      expect(result.success).toEqual({ result: "the summary" });
    }),
  );

  it.effect("stops at the limit", () =>
    Effect.gen(function* () {
      const { calls, result } = yield* run(fresh(graph), [false, false, false, false]);
      expect(calls).toHaveLength(7);
      expect(result.failure).toBe("Review: not approved after 2 corrections.");
    }),
  );

  it.effect("runs branches side by side, each with its corrections, and joins them once", () =>
    Effect.gen(function* () {
      const { calls, result } = yield* run(fresh(branched), (name) => name !== "front-review");
      const names = calls.map((call) => call.name);
      expect(names.toSorted()).toEqual(
        [
          "plan",
          "back",
          "back-review",
          "front",
          "front-review",
          "front/fix-1",
          "front-review/fix-1",
          "join",
        ].toSorted(),
      );
      expect(names.at(-1)).toBe("join");
      const brief = (name: string) => calls.find((call) => call.name === name)!.options.brief;
      expect(brief("back")).toContain("said by plan");
      expect(brief("back")).toContain("right now: Front, Front review.");
      expect(brief("back-review")).not.toContain("said by front");
      expect(brief("join")).toContain("said by back");
      expect(brief("join")).toContain("said by front/fix-1");
      expect(brief("join")).not.toContain("Working beside you");
      expect(result.success).toEqual({ result: "said by join" });
    }),
  );

  it.effect("ends the other branch's work, but not the join, when one is not approved", () =>
    Effect.gen(function* () {
      const { calls, result } = yield* run(fresh(branched), (name) => !name.startsWith("back-"));
      const names = calls.map((call) => call.name);
      expect(names).toContain("front-review");
      expect(names).not.toContain("join");
      expect(result.failure).toBe("Back review: not approved after 1 correction.");
    }),
  );

  it.effect("never lets typed text become code or end the drawing's comment", () =>
    Effect.gen(function* () {
      const nasty = '*/ throw 1; /* `${globalThis.x=1}` ");\n// t3-flow-version-end\n\u2028 \\*/';
      const drawn = {
        ...graph,
        title: nasty,
        agents: graph.agents.map((entry) => ({ ...entry, prompt: nasty })),
      };
      const source = fresh(drawn);
      expect((yield* run(source, [true])).calls[0]!.options.brief).toContain(nasty);
      expect(readFlowFile(source)?.graph).toEqual(drawn);
    }),
  );
});

describe("flow file", () => {
  it.effect("raises the version only when what runs changes, keeping older code when asked", () =>
    Effect.gen(function* () {
      const first = readFlowFile(fresh(graph))!;
      const moved = { ...graph, agents: graph.agents.map((entry) => ({ ...entry, x: 50 })) };
      expect(writeFlowFile(first, moved, { keepOlder: false }).version).toBe(1);

      const changed = { ...graph, corrections: [] };
      const kept = writeFlowFile(first, changed, { keepOlder: true });
      expect(kept.version).toBe(2);
      expect((yield* run(kept.source, [])).defined.map((entry) => entry.options.version)).toEqual([
        1, 2,
      ]);
      // The code of a version runs are still on is carried over as it was.
      expect(readFlowFile(kept.source)!.code.get(1)).toBe(first.code.get(1));

      const lean = writeFlowFile(first, changed, { keepOlder: false });
      expect((yield* run(lean.source, [])).defined.map((entry) => entry.options.version)).toEqual([
        2,
      ]);
      const old = flowGraphOfRun([lean], { workflow: "ship", version: 1 });
      expect(old).toEqual(graph);
    }),
  );

  it("is not read once edited by hand, but survives other line endings", () => {
    const source = fresh(graph);
    expect(readFlowFile(source.replace("Do Plan.", "Do more."))).toBeNull();
    expect(readFlowFile(source.replaceAll("\n", "\r\n"))?.graph).toEqual(graph);
  });

  it("holds the drawing it was given, whatever order its fields came in", () => {
    const agents = graph.agents.map(({ id, ...rest }) => ({ ...rest, id }));
    const read = readFlowFile(fresh({ ...graph, agents }))!.graph;
    expect(sameFlow(read, { ...graph, agents })).toBe(true);
    expect(sameFlow(read, { ...graph, title: "Other" })).toBe(false);
  });
});

it("names what is wrong with a graph", () => {
  const kinds = (changes: Partial<FlowGraph>) =>
    flowProblems({ ...graph, ...changes }).map((problem) => problem.kind);
  expect(kinds({})).toEqual([]);
  expect(kinds({ links: [] })).toEqual(["loose-agents"]);
  expect(
    kinds({
      links: [
        { from: "a", to: "b" },
        { from: "b", to: "a" },
      ],
    }),
  ).toEqual(["circle"]);
  expect(kinds({ corrections: [{ from: "a", to: "b", max: 1 }] })).toEqual(["bad-correction"]);
  expect(kinds({ agents: [...graph.agents, agent("d", "plan")] })).toContain("same-name");
  expect(withoutFlowAgent(graph, "b")).toMatchObject({
    links: [{ from: "a", to: "c" }],
    corrections: [],
  });
});

it("keeps corrections inside one branch, and branches out of circles", () => {
  expect(flowProblems(branched)).toEqual([]);
  expect(flowCorrectionTargets(branched, "fr")).toEqual(["f"]);
  expect(flowCorrectionTargets(branched, "j")).toEqual([]);
  // A second loop over an agent another one runs again would run it under the same step names.
  expect(
    flowCorrectionTargets({ ...graph, corrections: [{ from: "b", to: "a", max: 1 }] }, "c"),
  ).toEqual([]);
  expect(withFlowLink(branched, "j", "a")).toBe(branched);
  expect(withoutFlowAgent(branched, "j").links).toHaveLength(4);
  const added = withFlowAgent(graph, agent("d", "Docs"), "a");
  expect(added.links.at(-1)).toEqual({ from: "a", to: "d" });
});

it("shows where each agent stands through a correction", () => {
  const step = (name: string, status: WorkflowStep["status"], result: unknown = null) =>
    ({
      name,
      status,
      result,
      kind: "agent",
      threadId: `t-${name}`,
      environmentId: null,
    }) as WorkflowStep;
  const statuses = (steps: ReadonlyArray<WorkflowStep>, endedAt: string | null = null) =>
    [...flowAgentRuns(graph, { endedAt }, steps).values()].map((entry) => entry.status);
  const before = [
    step("plan", "completed"),
    step("build", "completed"),
    step("review", "completed", { approved: false }),
  ];
  expect(statuses([step("plan", "running")])).toEqual(["running", "waiting", "waiting"]);
  expect(statuses([...before, step("build/fix-1", "running")])).toEqual([
    "done",
    "running",
    "waiting",
  ]);
  expect(statuses([step("plan", "failed")], "2026-01-01")).toEqual([
    "failed",
    "skipped",
    "skipped",
  ]);
  expect(flowAgentRuns(graph, { endedAt: null }, before).get("c")?.approved).toBe(false);

  const beside = [step("plan", "completed"), step("back", "running"), step("front", "running")];
  const branches = flowAgentRuns(branched, { endedAt: null }, beside);
  expect([...branches].filter(([, { status }]) => status === "running").map(([id]) => id)).toEqual([
    "b",
    "f",
  ]);
});
