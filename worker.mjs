export default {
  fetch(request) {
    const { pathname } = new URL(request.url);
    if (pathname === "/health" && request.method === "GET") {
      return Response.json({ status: "ok" });
    }
    return new Response(null, { status: 404 });
  },
};
