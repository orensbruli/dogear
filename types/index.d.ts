// requestId of a row is the message uuid (tool_use_id for tool rows).
// `at` is epoch milliseconds; marks saved by 0.1.0 lack it.
export type Mark = { requestId: string; note: string; text: string; at?: number }

declare module 'claude-code' {
  interface PluginState {
    dogear: { marks: Mark[] }
  }
}
