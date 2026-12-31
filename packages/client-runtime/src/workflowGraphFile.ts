import { fileContentRevision } from "@t3tools/shared/fileContentRevision";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import {
  FlowGraph,
  flowBefore,
  flowLoop,
  flowOrder,
  flowProblems,
  flowStepName,
} from "./workflowGraph.ts";

/** What sets a correction round's step apart from the agent's first: `implement/fix-1`. */
export const FLOW_ROUND_MARK = "/fix-";
/** Starts the pool a flow holds its project in, and so the name of the step that waits for it. */
export const FLOW_POOL = "t3-flow:";
// Drawings of versions whose code is gone are kept for their old runs, up to this many.
const DRAWINGS_KEPT = 20;

const HEADER = "// t3-flow ";
const NOTE =
  "// Made by the visual editor on the Workflows page. Edited by hand, it opens as code from then on.";
const DATA_START = "/* t3-flow-graph";
const DATA_END = "*/";
const codeStart = (version: number) => `// t3-flow-version ${version}`;
const CODE_END = "// t3-flow-version-end";

const FlowDrawings = Schema.Array(Schema.Struct({ version: Schema.Int, graph: FlowGraph }));
const FlowDrawingsJson = Schema.fromJsonString(FlowDrawings);
const readDrawings = Schema.decodeUnknownOption(FlowDrawingsJson);
const writeDrawings = Schema.encodeSync(FlowDrawingsJson);

export interface FlowFile {
  readonly version: number;
  readonly graph: FlowGraph;
  /** Every version's drawing, oldest first, the current one included. */
  readonly drawings: typeof FlowDrawings.Type;
  /** The code of the versions the file still defines, by version. */
  readonly code: ReadonlyMap<number, string>;
}

// Everything a person typed goes into the code as a JSON literal, never as code.
const literal = (value: unknown) => JSON.stringify(value);

/** The workflow for one version of a graph. The graph must have no problems. */
function versionCode(graph: FlowGraph, version: number): string {
  const order = flowOrder(graph);
  if ("problem" in order || flowProblems(graph).length > 0) {
    throw new Error("A flow with problems has no code.");
  }
  const { agents } = order;
  const at = (id: string) => agents.findIndex((agent) => agent.id === id);
  const before = agents.map(({ id }) => flowBefore(graph, id));
  const correctionOf = (index: number) =>
    graph.corrections.find(({ from }) => from === agents[index]!.id);
  const into = (index: number) => graph.links.filter(({ to }) => to === agents[index]!.id).length;
  const after = (index: number) =>
    graph.links.filter(({ from }) => from === agents[index]!.id).map(({ to }) => at(to));

  const output = (index: number) =>
    correctionOf(index) === undefined ? `r${index}.value` : `r${index}.value.summary`;
  const resultsOf = (indexes: ReadonlyArray<number>) =>
    indexes.flatMap((index) => [literal(`## Result of ${agents[index]!.name}`), output(index)]);
  const brief = (parts: ReadonlyArray<string>) => `brief: [${parts.join(", ")}].join("\\n\\n"),`;

  const first = (index: number) => {
    const agent = agents[index]!;
    const reviews = correctionOf(index) !== undefined;
    const beside = agents.filter(
      ({ id }, other) =>
        other !== index && !before[index]!.has(id) && !before[other]!.has(agent.id),
    );
    return [
      `r${index} = yield* agent(${literal(flowStepName(agent))}, {`,
      `  project: payload.project,`,
      `  title: ${literal(`${graph.title}: ${agent.name}`)},`,
      `  model: ${literal(agent.model)},`,
      `  ${brief([
        literal(agent.prompt),
        literal("## Task"),
        "payload.task",
        ...resultsOf([...agents.keys()].filter((other) => before[index]!.has(agents[other]!.id))),
        ...(beside.length === 0
          ? []
          : [
              literal(
                `## Working beside you\nThese agents may be changing files in this same folder right now: ${beside.map(({ name }) => name).join(", ")}. Keep to your own part. Changes you did not make are theirs: do not undo, fix or commit them.`,
              ),
            ]),
        ...(reviews ? ["REVIEW_RULES"] : []),
      ])}`,
      ...(reviews ? ["  returns: Review,"] : []),
      `});`,
    ];
  };
  const again = (loop: ReadonlyArray<number>, place: number) => {
    const index = loop[place]!;
    const reviewer = loop.at(-1)!;
    return [
      `r${index} = yield* agent(${literal(flowStepName(agents[index]!) + FLOW_ROUND_MARK)} + round, {`,
      `  thread: r${index}.thread,`,
      `  ${brief(
        place === 0
          ? [
              literal("The review asked for corrections. Settle each one and say what changed."),
              literal("## Review"),
              `r${reviewer}.value.summary`,
              `...r${reviewer}.value.corrections.map((item) => "- " + item)`,
            ]
          : [
              literal("The work was corrected. Do your part again on what is there now."),
              ...resultsOf(loop.slice(0, place)),
              ...(index === reviewer ? ["REVIEW_RULES"] : []),
            ],
      )}`,
      ...(index === reviewer ? ["  returns: Review,"] : []),
      `});`,
    ];
  };
  const corrected = (index: number) => {
    const correction = correctionOf(index);
    if (correction === undefined) return [];
    const { max } = correction;
    const loop = (flowLoop(graph, correction) ?? []).map(at);
    return [
      `for (let round = 1; !r${index}.value.approved && round <= ${max}; round++) {`,
      ...loop.flatMap((_, place) => again(loop, place)).map((line) => `  ${line}`),
      `}`,
      // The branches beside it still end their work; only what comes after this one does not run.
      `if (!r${index}.value.approved) return void rejected.push(${literal(
        `${agents[index]!.name}: not approved after ${max} ${max === 1 ? "correction" : "corrections"}.`,
      )});`,
    ];
  };
  // An agent runs what comes after it, so the last branch to end is the one that goes on past a
  // join. Nothing waits in memory, which would keep the engine from putting the run to rest.
  const branch = (index: number) => {
    const next = after(index).map((other) => (into(other) > 1 ? `join${other}` : `run${other}`));
    return [
      `const run${index} = Effect.gen(function* () {`,
      ...[
        ...first(index),
        ...corrected(index),
        ...(next.length === 0
          ? []
          : next.length === 1
            ? [`yield* ${next[0]};`]
            : [
                `yield* Effect.all([${next.join(", ")}], { concurrency: "unbounded", discard: true });`,
              ]),
      ].map((line) => `  ${line}`),
      `});`,
      ...(into(index) > 1
        ? [
            `let left${index} = ${into(index)};`,
            `const join${index} = Effect.suspend(() => (--left${index} > 0 ? Effect.void : run${index}));`,
          ]
        : []),
    ];
  };
  const ends = [...agents.keys()].filter((index) => after(index).length === 0);
  const steps = [
    `let ${agents.map((_, index) => `r${index}`).join(", ")};`,
    `const rejected = [];`,
    ...[...agents.keys()].reverse().flatMap(branch),
    `yield* run0;`,
    `if (rejected.length > 0) return yield* stop(rejected.join(" "));`,
  ];
  const result =
    ends.length === 1 ? output(ends[0]!) : `[${resultsOf(ends).join(", ")}].join("\\n\\n")`;
  const review =
    graph.corrections.length === 0
      ? []
      : [
          `  const Review = Schema.Struct({ approved: Schema.Boolean, summary: Schema.String, corrections: Schema.Array(Schema.String) });`,
          `  const REVIEW_RULES = ${literal(
            "Send approved=true only if nothing has to change. Otherwise send approved=false and list each needed correction in corrections.",
          )};`,
        ];

  return [
    `{`,
    `  const { workflow, agent, title, within, stop } = T3;`,
    ...review,
    `  workflow(`,
    `    ${literal(graph.workflow)},`,
    `    { version: ${version}, payload: Schema.Struct({ task: Schema.String, project: Schema.String }) },`,
    `    Effect.fn(function* (payload) {`,
    `      yield* title(${literal(`${graph.title}: `)} + payload.task.slice(0, 80));`,
    `      // The agents share the project's folder, so one flow works in it at a time.`,
    `      return yield* within(${literal(FLOW_POOL)} + payload.project, { limit: 1 }, Effect.gen(function* () {`,
    ...steps.map((line) => `        ${line}`),
    `        return { result: ${result} };`,
    `      }));`,
    `    }),`,
    `  );`,
    `}`,
  ].join("\n");
}

function render(drawings: FlowFile["drawings"], code: ReadonlyMap<number, string>): string {
  const body = [
    NOTE,
    DATA_START,
    // JSON reads `\/` as `/`, so nothing typed can end the comment.
    writeDrawings(drawings).replaceAll("*/", "*\\/"),
    DATA_END,
    ...[...code]
      .sort(([left], [right]) => left - right)
      .flatMap(([version, text]) => ["", codeStart(version), text, CODE_END]),
    "",
  ].join("\n");
  return `${HEADER}${fileContentRevision(body)}\n${body}`;
}

/**
 * The file a save writes. What runs keeps its version when the change is only to the drawing;
 * anything else is a new one. `keepOlder` leaves the older versions' code in, for a server that
 * says runs of them have not ended.
 */
export function writeFlowFile(
  previous: FlowFile | null,
  graph: FlowGraph,
  options: { readonly keepOlder: boolean },
): { readonly source: string; readonly version: number } {
  const same =
    previous !== null &&
    versionCode(graph, previous.version) === previous.code.get(previous.version);
  const version = previous === null ? 1 : same ? previous.version : previous.version + 1;
  const older = (previous?.drawings ?? []).filter((drawing) => drawing.version !== version);
  const code = new Map(options.keepOlder ? previous?.code : []);
  code.set(version, versionCode(graph, version));
  const recent = older.slice(-(DRAWINGS_KEPT - 1));
  return {
    source: render(
      [
        ...older.filter((drawing) => recent.includes(drawing) || code.has(drawing.version)),
        { version, graph },
      ],
      code,
    ),
    version,
  };
}

/** The flow a definition file holds, or null for one written or since edited by hand. */
export function readFlowFile(text: string): FlowFile | null {
  if (!text.startsWith(HEADER)) return null;
  // An editor or a checkout that only changed the line endings changed nothing.
  const source = text.replaceAll("\r\n", "\n");
  const firstLine = source.indexOf("\n");
  const body = source.slice(firstLine + 1);
  if (source.slice(HEADER.length, firstLine) !== fileContentRevision(body)) return null;
  const lines = body.split("\n");
  const drawings = Option.getOrNull(readDrawings(lines[lines.indexOf(DATA_START) + 1]));
  const current = drawings?.at(-1);
  if (drawings === null || current === undefined) return null;
  const code = new Map<number, string>();
  for (const { version } of drawings) {
    const start = lines.indexOf(codeStart(version));
    if (start === -1) continue;
    code.set(version, lines.slice(start + 1, lines.indexOf(CODE_END, start)).join("\n"));
  }
  return { version: current.version, graph: current.graph, drawings, code };
}
