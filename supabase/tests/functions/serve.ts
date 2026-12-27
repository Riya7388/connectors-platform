// Stands in for deno.land/std serve(): keeps the handler so that a test can call it.
export function serve(handler: (req: Request) => Promise<Response>) {
  (globalThis as any).handler = handler
}
