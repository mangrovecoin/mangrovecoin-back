export const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
};

export function ok(body: any = {}) {
  return {
    statusCode: 200,
    headers: corsHeaders,
    body: JSON.stringify(body),
  };
}

export function badRequest(message = "Bad request") {
  return {
    statusCode: 400,
    headers: corsHeaders,
    body: JSON.stringify({ error: message }),
  };
}

export function serverError(err: any) {
  console.error("Lambda error:", err);
  return {
    statusCode: 500,
    headers: corsHeaders,
    body: JSON.stringify({ error: "Internal server error" }),
  };
}
