import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { config } from "./config.js";

export type AuthUser = { id: string; email: string };
export type AuthRequest = Request & { authUser?: AuthUser };

export function signSession(user: AuthUser) {
  return jwt.sign(user, config.jwtSecret, { expiresIn: "8h" });
}

export function requireAuth(request: AuthRequest, response: Response, next: NextFunction) {
  const token = request.cookies?.eko_session;
  if (!token) {
    response.status(401).json({ error: "Debes iniciar sesión." });
    return;
  }

  try {
    const payload = jwt.verify(token, config.jwtSecret);
    if (typeof payload === "string" || typeof payload.id !== "string" || typeof payload.email !== "string") {
      response.status(401).json({ error: "La sesión no es válida." });
      return;
    }
    request.authUser = { id: payload.id, email: payload.email };
    next();
  } catch {
    response.status(401).json({ error: "La sesión expiró o no es válida." });
  }
}
