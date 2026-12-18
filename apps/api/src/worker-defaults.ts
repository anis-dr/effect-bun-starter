// Workers invocation events include the raw URL, even when the application
// omits it. Keep only our own structured logs.
export const workerDefaults = {
  compatibility: { date: "2026-09-01" },
  observability: {
    enabled: true,
    logs: { enabled: true, invocationLogs: false },
    traces: { enabled: false },
  },
};
