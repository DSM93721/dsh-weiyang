// Resolve the workspace of the current DSH session without persisting any
// workspace state. The workingDirectory service is preferred; the session
// header is the fallback for test harnesses and detached calls.

export function captureWorkingDirectory(ctx) {
  if (ctx && typeof ctx.get === 'function') {
    try {
      const service = ctx.get('workingDirectory');
      if (service) return service;
    } catch {
      // Fall through to ctx.workingDirectory.
    }
  }
  return ctx?.workingDirectory || null;
}

export function makeWorkspaceResolver(service) {
  return function workspaceOf(exec) {
    const session = exec?.agent?.session;
    if (service && typeof service.get === 'function' && session) {
      try {
        const current = service.get(session);
        if (typeof current === 'string' && current.trim()) return current.trim();
      } catch {
        // Fall through to the session header.
      }
    }
    const cwd = session?.header?.cwd;
    return typeof cwd === 'string' && cwd.trim() ? cwd.trim() : null;
  };
}
