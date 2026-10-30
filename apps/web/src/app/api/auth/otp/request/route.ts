import { getDb } from "@aagaya/db";
import { OtpRequestBody } from "@/lib/contracts";
import { requestOtp } from "@/server/auth";
import { clientIp, json, readJson, route } from "@/server/http";
import { LIMITS, rateLimit } from "@/server/rate-limit";

export const POST = route(async (req) => {
  const body = await readJson(req, OtpRequestBody);
  const ip = clientIp(req);
  await rateLimit(LIMITS.otpIp, ip);
  return json(await requestOtp(getDb(), { phone: body.phone, ip }));
});
