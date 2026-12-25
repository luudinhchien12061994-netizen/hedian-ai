import { useEffect, useState } from "react";
import type { Evaluation } from "@hedian/contracts";
import { api } from "../../lib/api";
import { evaluationFacts, type EvaluationFacts } from "../../content/story";

let inflight: Promise<Evaluation | null> | null = null;
let resolved: Evaluation | null = null;

/** Shared read-only loader for /api/v1/evaluation so buttons and tour never hardcode counts. */
export function loadEvaluationOnce(): Promise<Evaluation | null> {
  if (resolved) return Promise.resolve(resolved);
  if (!inflight) {
    inflight = api
      .getEvaluation()
      .then((data) => {
        resolved = data;
        return data;
      })
      .catch(() => {
        inflight = null;
        return null;
      });
  }
  return inflight;
}

export function useEvaluationFacts(): EvaluationFacts | null {
  const [data, setData] = useState<Evaluation | null>(resolved);

  useEffect(() => {
    if (resolved) {
      setData(resolved);
      return;
    }
    let alive = true;
    void loadEvaluationOnce().then((d) => {
      if (alive && d) setData(d);
    });
    return () => {
      alive = false;
    };
  }, []);

  return data ? evaluationFacts(data) : null;
}
