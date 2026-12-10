import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { ZodError, type ZodType, type z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { env } from "@/lib/env";
import { ApiError } from "./errors";

export type ApiSuccess<T> = { data: T; meta?: Record<string, unknown> };
export type ApiFailure = { error: { code: string; message: string; details?: unknown } };

export function ok<T>(data: T, meta?: Record<string, unknown>, status = 200) {
  return NextResponse.json<ApiSuccess<T>>(meta ? { data, meta } : { data }, { status });
}

export const created = <T>(data: T) => ok(data, undefined, 201);

export function clientIp(req: NextRequest) {
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || null;
}

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * CSRF defence for cookie-authenticated JSON APIs: SameSite=Lax cookies plus a strict
 * Origin check on every state-changing request.
 */
function assertSameOrigin(req: NextRequest) {
  if (SAFE_METHODS.has(req.method)) return;
  const origin = req.headers.get("origin");
  const allowed = new Set([new URL(env.APP_URL).origin, req.nextUrl.origin]);
  if (!origin || !allowed.has(origin)) {
    throw new ApiError("FORBIDDEN", "Cross-origin request rejected");
  }
}

function toResponse(err: unknown) {
  if (err instanceof ApiError) {
    const res = NextResponse.json<ApiFailure>(
      { error: { code: err.code, message: err.message, details: err.details } },
      { status: err.status },
    );
    const retry = (err.details as { retryAfter?: number } | undefined)?.retryAfter;
    if (retry) res.headers.set("Retry-After", String(retry));
    return res;
  }
  if (err instanceof ZodError) {
    return NextResponse.json<ApiFailure>(
      {
        error: {
          code: "VALIDATION_FAILED",
          message: "Some fields need attention",
          details: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
        },
      },
      { status: 422 },
    );
  }
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === "P2002") {
      return NextResponse.json<ApiFailure>({ error: { code: "CONFLICT", message: "A record with these details already exists" } }, { status: 409 });
    }
    if (err.code === "P2025" || err.code === "P2023") {
      // P2023: a malformed id (e.g. not a UUID) in the path. It cannot match a record.
      return NextResponse.json<ApiFailure>({ error: { code: "NOT_FOUND", message: "Record not found" } }, { status: 404 });
    }
    if (err.code === "P2003" || err.code === "P2004") {
      return NextResponse.json<ApiFailure>({ error: { code: "BAD_REQUEST", message: "The request references data that is invalid or in use" } }, { status: 400 });
    }
  }
  // Log the error type and message only: never request bodies (may contain personal data).
  console.error("[api] unhandled error:", err instanceof Error ? `${err.name}: ${err.message}` : "unknown");
  return NextResponse.json<ApiFailure>({ error: { code: "INTERNAL", message: "Something went wrong. Please try again." } }, { status: 500 });
}

type Ctx<P> = { params: Promise<P> };

/** Wraps a route handler with origin checks and uniform error responses. */
export function route<P = Record<string, string>>(fn: (req: NextRequest, ctx: Ctx<P>) => Promise<Response>) {
  return async (req: NextRequest, ctx: Ctx<P>) => {
    try {
      assertSameOrigin(req);
      return await fn(req, ctx);
    } catch (err) {
      return toResponse(err);
    }
  };
}

const MAX_JSON_BYTES = 256 * 1024;

export async function parseJson<S extends ZodType>(req: NextRequest, schema: S): Promise<z.infer<S>> {
  const type = req.headers.get("content-type") ?? "";
  if (!type.includes("application/json")) throw new ApiError("UNSUPPORTED_MEDIA_TYPE", "Expected application/json");
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > MAX_JSON_BYTES) throw new ApiError("PAYLOAD_TOO_LARGE", "Request body too large");
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    throw new ApiError("BAD_REQUEST", "Malformed JSON body");
  }
  return schema.parse(body);
}

export function parseQuery<S extends ZodType>(req: NextRequest, schema: S): z.infer<S> {
  return schema.parse(Object.fromEntries(req.nextUrl.searchParams));
}
