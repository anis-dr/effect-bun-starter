import { createCsrfMiddleware, createStart } from "@tanstack/react-start";

// Server functions forward the visitor's session cookie to the API, so only
// this site's own pages may call them: requests whose Sec-Fetch-Site or
// Origin says another site sent them get a 403. Page loads are not checked.
const csrfMiddleware = createCsrfMiddleware({
  filter: (context) => context.handlerType === "serverFn",
});

export const startInstance = createStart(() => ({
  requestMiddleware: [csrfMiddleware],
}));
