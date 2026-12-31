# Glossary

Terms for flows, the drawn kind of workflow.

- **Flow**: a workflow made in the visual editor. Its drawing is the source; its `.ts` file is generated from it. A file edited by hand is a plain workflow again.
- **Agent**: one box of a flow, with a name, a model, an effort and a role. It runs as one workflow step in its own thread.
- **Role**: what an agent is there to do. The task and the answers of the agents before it are added when it runs.
- **Link**: the order between two agents. One agent starts the flow and links never close a circle.
- **Branch**: agents that follow each other. Several links out of an agent start branches that work at once, in the same folder.
- **Join**: an agent several branches lead to. It waits for all of them.
- **Reviewer**: an agent that may send work back, inside its own branch only.
- **Correction**: one trip back from a reviewer to an earlier agent and forward again, in the same threads. Each reviewer has its own limit.
- **Not approved**: how a run stops when a reviewer still objects after its last correction. The other branches end their work first and the join does not run. It is not a failure.
- **Run**: one start of a flow, with a task and a project. Runs on the same project take turns.
