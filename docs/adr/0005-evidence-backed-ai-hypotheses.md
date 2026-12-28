# ADR 0005: Evidence-Backed AI Hypotheses Invariant

- **Status:** Accepted
- **Date:** 2026-12-27

## Context

SignalBridge will assist engineering teams during high-pressure production incidents using AI-assisted correlation, root-cause analysis, and postmortem drafting. Unqualified AI assertions can mislead responders, delay mitigation, and erode operator trust.

## Decision

Establish a permanent product and engineering invariant across data models, APIs, prompts, and UI components:

- AI-generated root-cause conclusions must always be framed as **hypotheses**, never as guaranteed facts.
- Every hypothesis must link to explicit **supporting evidence** (correlated events, logs, deployment records, or service dependency edges) and include confidence/uncertainty metadata when implemented in later phases.
- Human responders retain final authority to confirm, reject, or annotate hypotheses.

## Consequences

- **Positive:** Safer incident response, auditable reasoning, and clear differentiation between observed facts and probabilistic inference.
- **Negative:** Requires evidence-linking data models and careful UX copy in future phases.
