import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { isValidEmail, normalizeClientId, normalizeEmail, type AccessKeyDoc } from "@/lib/access-control";
import { checkRateLimit, getClientIp, getSigningSecret, incrementRateBucket } from "@/lib/auth";
import { verifyHumanSubmission } from "@/lib/captcha";
import { hasResendConfigured, sendResendEmail } from "@/lib/email";
import { getMongoDb } from "@/lib/mongo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };
export async function POST(req: NextRequest) {
  const rl = await checkRateLimit(req, { bucket: "recover", maxRequests: 5, windowMs: 15 * 60_000 });
  if (!rl.allowed) return NextResponse.json({ ok:false, error:"Too many recovery attempts. Please try again later." }, { status:429, headers });
  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return NextResponse.json({ok:false,error:"Invalid request."},{status:400,headers}); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return NextResponse.json({ok:false,error:"Invalid request."},{status:400,headers});
  const human = await verifyHumanSubmission({turnstileToken: typeof body.turnstileToken === 'string' ? body.turnstileToken : undefined, expectedAction:"recover",challengeToken:typeof body.challengeToken === 'string'?body.challengeToken:undefined,challengeAnswer:typeof body.challengeAnswer === 'string'?body.challengeAnswer:undefined,remoteIp:getClientIp(req)});
  if (!human.ok) return NextResponse.json({ok:false,code:"CAPTCHA_FAILED",error:human.error || "Complete human verification."},{status:400,headers});
  const email = normalizeEmail(typeof body.email === "string" ? body.email : "");
  const clientId = normalizeClientId(typeof body.clientId === "string" ? body.clientId : "");
  if (!isValidEmail(email)) return NextResponse.json({ok:false,error:"Enter a valid email address."},{status:400,headers});
  const emailHash = crypto.createHmac('sha256',getSigningSecret()).update('recover:'+email).digest('hex');
  const emailLimit = await incrementRateBucket('recover-email:'+emailHash, 3, 60*60_000);
  if (!emailLimit.allowed) return NextResponse.json({ok:false,error:"Too many recovery attempts. Please try again later."},{status:429,headers});
  const db = await getMongoDb();
  if (!db || !hasResendConfigured()) return NextResponse.json({ok:false,error:"Recovery is temporarily unavailable. Please contact support."},{status:503,headers});
  const matches = await db.collection<AccessKeyDoc>('access_keys').find({$or:[{email},{buyerEmail:email}],active:true,...(clientId?{clientId}:{})}).limit(2).toArray();
  if (!matches.length) return NextResponse.json({ok:false,error:"No active account was found for those details."},{status:404,headers});
  if (matches.length > 1) return NextResponse.json({ok:false,error:"More than one account uses this email. Enter your Client ID too."},{status:409,headers});
  const token=crypto.randomBytes(32).toString('base64url'); const digest=crypto.createHash('sha256').update(token).digest('hex');
  const configured=(process.env.NEXT_PUBLIC_SITE_URL || 'https://oxint.vercel.app').trim().replace(/\/$/,'');
  let origin: URL; try { origin=new URL(configured); if(origin.protocol !== 'https:' && !(process.env.NODE_ENV !== 'production' && origin.protocol === 'http:' && ['localhost','127.0.0.1'].includes(origin.hostname))) throw Error(); } catch { return NextResponse.json({ok:false,error:"Recovery is temporarily unavailable. Please contact support."},{status:503,headers}); }
  await db.collection('account_recovery').insertOne({_id:digest as never,keyId:matches[0]._id,expiresAt:new Date(Date.now()+15*60_000),createdAt:new Date()});
  const url = `${origin.origin}/recover#${token}`;
  const sent=await sendResendEmail({to:email,subject:'Reset your OXINT passcode',html:`<p>A passcode reset was requested for your OXINT account.</p><p><a href="${url}">Open secure recovery</a></p><p>This link expires in 15 minutes and can be used once. If you did not request it, ignore this email.</p>`,text:`Reset your OXINT passcode: ${url}\nThis link expires in 15 minutes and can be used once. If you did not request this, ignore this email.`});
  if (!sent.ok) { await db.collection('account_recovery').deleteOne({_id:digest as never}); return NextResponse.json({ok:false,error:"Could not send the recovery email. Please try again."},{status:503,headers}); }
  return NextResponse.json({ok:true,message:"Recovery link sent. Check your email."},{headers});
}
