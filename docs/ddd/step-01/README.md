# Step 1 · Requirement Analysis Docket

Run with the *Control the Output* loop (Discover → Define → Generate → Analyse → Validate → Refine)
and the quad model from the *Agentic Roadmap*.

## Quad tracker

| Deliverable | What it is | Owner | Status |
|---|---|---|---|
| D1 · schema design | The frozen structure of the docket | Person | **Discover in progress** |
| D2 · schema scorecard | How D1 is judged | Person | Not started |
| D3 · output document | The docket, generated inside D1 | Person, with LLM help | Not started |
| D4 · output scorecard | How D3 is judged; defined after D1 passes, before D3 exists | Person | Not started |

The step closes only when D1 passes D2 and D3 passes D4: score ≥ 90 and no critical dimension below 4.

## Discover material

| File | What it is |
|---|---|
| [claude-run-1-uncontrolled.md](discover/claude-run-1-uncontrolled.md) | Claude's first attempt, structure *and* content chosen by the LLM. Kept as an example of uncontrolled output. |
| [claude-run-2-structure.md](discover/claude-run-2-structure.md) | Claude's structure-only proposal: 8 sections, 44 parameters. |
| [prompt-for-other-llms.md](discover/prompt-for-other-llms.md) | The same request for two other LLMs, without the confidential docket. |
| *gpt-run-1-structure.md* | To do (you) |
| *gemini-run-1-structure.md* | To do (you) |

Discover is done when you can explain every parameter in your own words and another run adds almost
nothing new.
