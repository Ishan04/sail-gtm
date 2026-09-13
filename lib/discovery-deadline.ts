/** A single deadline shared by sequential discovery stages. No user data in logs. */
export type DiscoveryStage = "context" | "data" | "candidates" | "ranking";

export class DiscoveryDeadlineError extends Error {
  stage: DiscoveryStage;

  constructor(stage: DiscoveryStage) {
    super("Discovery deadline exceeded");
    this.name = "DiscoveryDeadlineError";
    this.stage = stage;
  }
}

export function createDiscoveryDeadline(
  requestSignal: AbortSignal,
  budgetMs = 120_000,
  log: (entry: { stage: DiscoveryStage; duration_ms: number; outcome: string }) => void =
    (entry) => console.info("discover_timing", entry),
) {
  const controller = new AbortController();
  let stage: DiscoveryStage = "context";
  const cancel = () => controller.abort(new Error("Discovery request cancelled"));
  requestSignal.addEventListener("abort", cancel, { once: true });
  if (requestSignal.aborted) cancel();
  const timer = setTimeout(() => {
    controller.abort(new DiscoveryDeadlineError(stage));
  }, budgetMs);

  return {
    signal: controller.signal,
    async run<T>(nextStage: DiscoveryStage, operation: () => PromiseLike<T>): Promise<T> {
      stage = nextStage;
      const stageStarted = performance.now();
      let outcome = "success";
      let onAbort: () => void = () => {};
      try {
        controller.signal.throwIfAborted();
        const cancelled = new Promise<never>((_, reject) => {
          onAbort = () => reject(controller.signal.reason);
          controller.signal.addEventListener("abort", onAbort, { once: true });
        });
        // Race also bounds dependencies that cannot accept an AbortSignal.
        return await Promise.race([Promise.resolve().then(() => {
          controller.signal.throwIfAborted();
          return operation();
        }), cancelled]);
      } catch (error) {
        outcome = controller.signal.aborted ? "aborted" : "error";
        throw error;
      } finally {
        controller.signal.removeEventListener("abort", onAbort);
        log({ stage, duration_ms: Math.round(performance.now() - stageStarted), outcome });
      }
    },
    dispose() {
      clearTimeout(timer);
      requestSignal.removeEventListener("abort", cancel);
    },
  };
}
