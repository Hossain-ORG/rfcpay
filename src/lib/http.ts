import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { PaymentError } from "./payments/matcher";
import { zodErrorResponse } from "./payments/validation";

export function jsonError(error: unknown) {
  if (error instanceof PaymentError) {
    return NextResponse.json({ error: error.message, code: error.code, ...(error.details ?? {}) }, { status: error.httpStatus });
  }
  if (error instanceof ZodError) {
    return NextResponse.json(zodErrorResponse(error), { status: 400 });
  }
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
    return NextResponse.json({ error: "Record not found." }, { status: 404 });
  }
  console.error("[api] unexpected error", error);
  return NextResponse.json({ error: "Internal server error" }, { status: 500 });
}

export async function readJson(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    throw new PaymentError("BAD_JSON", "Request body must be valid JSON.", 400);
  }
}
