import { apiResponse, preflight, requestId } from "@/lib/api-http";
import { openapi } from "@/lib/api-openapi";

export const dynamic = "force-dynamic";
export const OPTIONS = preflight("GET");
export function GET() {
  const id = requestId();
  const { headers } = apiResponse(id, null, 204);
  return Response.json({ ...openapi, "x-requestId": id }, { headers });
}
